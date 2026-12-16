import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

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

jest.mock('../features/realtime/useCustomerRealtimeSync', () => ({
  useCustomerRealtimeSync: jest.fn(),
  useRealtimeStatusStore: () => ({ connectionState: 'CONNECTED', lastSyncedAt: null }),
}));

import { apiClient } from '../services/api-client';
import { secureStorage } from '../services/secure-storage';
import * as AuthHookModule from '../features/auth/useAuth';
import { useRegistration } from '../features/registration/useRegistration';
import MainTabsLayout from '../app/(main)/_layout';
import {
  canAccessRouteGroup,
  evaluateRouteAccess,
  resolveHydratedSessionIdentity,
  resolveInitialAuthDestination,
} from '../features/auth/unified/routeGuard';

function createJwt(payload: Record<string, any>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

function makeEmbedding(): number[] {
  return Array.from({ length: 128 }, (_, i) => Number((0.01 * ((i % 7) + 1)).toFixed(4)));
}

function captureRegistrationHook(qc: QueryClient, enableStatusPolling = false) {
  let latest!: ReturnType<typeof useRegistration>;
  function Harness() {
    latest = useRegistration({ enableStatusPolling });
    return null;
  }
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <Harness />
    </QueryClientProvider>
  );
  return latest;
}

async function hydrateRealAuthSession(qc: QueryClient): Promise<any> {
  function Harness() {
    AuthHookModule.useAuth();
    return null;
  }
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <Harness />
    </QueryClientProvider>
  );
  const queries = qc.getQueryCache().findAll({ queryKey: ['auth', 'session'] });
  expect(queries.length).toBe(1);
  return await queries[0]!.fetch();
}

describe('Gate 4.2.1.1 — Registration Identity Consistency Verification', () => {
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
    jest.restoreAllMocks();
  });

  it('traces Register -> Persist Session -> Hydrate Session -> Pending Approval Route -> Approved Dashboard transition', async () => {
    const dairyId = '11111111-1111-4111-8111-111111111111';
    const customerId = '22222222-2222-4222-8222-222222222222';
    const globalCustomerId = '33333333-3333-4333-8333-333333333333';
    const centerId = '44444444-4444-4444-8444-444444444444';

    // Simulate prior verified OTP phone discovery session (GUEST_FARMER before registration)
    await secureStorage.savePhoneNumber('+919876543210');
    await secureStorage.saveSession({
      accessToken: createJwt({
        userId: 'unregistered:+919876543210',
        globalCustomerId,
        actorType: 'CUSTOMER',
        role: 'GUEST_FARMER',
        tokenType: 'access',
      }),
      refreshToken: createJwt({
        userId: 'unregistered:+919876543210',
        globalCustomerId,
        actorType: 'CUSTOMER',
        role: 'GUEST_FARMER',
        tokenType: 'access',
      }),
      globalCustomerId,
      status: 'UNREGISTERED',
      actorType: 'CUSTOMER',
      role: 'GUEST_FARMER',
    });

    // Exact backend POST /api/v1/customers/register response contract (customers.routes.ts lines 1054-1113)
    const regAccessToken = createJwt({
      userId: customerId,
      organizationId: dairyId,
      centerId,
      globalCustomerId,
      role: 'FARMER_CUSTOMER',
      actorType: 'CUSTOMER',
      tokenType: 'access',
    });
    const regRefreshToken = createJwt({
      userId: customerId,
      organizationId: dairyId,
      centerId,
      globalCustomerId,
      role: 'FARMER_CUSTOMER',
      actorType: 'CUSTOMER',
      tokenType: 'refresh',
    });

    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        partialSuccess: false,
        customerCreated: true,
        biometricEnrolled: true,
        accessToken: regAccessToken,
        refreshToken: regRefreshToken,
        expiresIn: 86400,
        customerUuid: customerId,
        status: 'PENDING_APPROVAL',
        submissionTimestamp: '2026-12-16T08:30:00.000Z',
        data: {
          id: customerId,
          globalCustomerId,
          organizationId: dairyId,
          centerId,
          fullName: 'Suresh Jadhav',
          registrationStatus: 'PENDING_APPROVAL',
          faceTemplateEnrolled: true,
          isBiometricEnrolled: true,
        },
      },
    } as any);

    // 1. Register via real useRegistration hook
    const regQc = new QueryClient();
    const regHook = captureRegistrationHook(regQc, false);
    const result = await regHook.register({
      selectedDairyId: dairyId,
      fullName: 'Suresh Jadhav',
      village: 'Manchar',
      milkSupplyType: 'COW',
      biometricConsent: true,
      faceTemplate: {
        modelVersion: 'sface_int8_2021dec',
        embedding: makeEmbedding(),
        confidence: 0.94,
        sampleCount: 5,
      },
      idempotencyKey: 'REG-TEST-001',
    });
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(result.customerUuid).toBe(customerId);
    expect(result.status).toBe('PENDING_APPROVAL');

    // 2. Verify exact persisted identity in secureStorage
    expect(await secureStorage.getAccessToken()).toBe(regAccessToken);
    expect(await secureStorage.getRefreshToken()).toBe(regRefreshToken);
    expect(await secureStorage.getCustomerId()).toBe(customerId);
    expect(await secureStorage.getGlobalCustomerId()).toBe(globalCustomerId);
    expect(await secureStorage.getDairyId()).toBe(dairyId);
    expect(await (secureStorage as any).getRawActorType()).toBe('CUSTOMER');
    expect(await secureStorage.getUserRole()).toBe('FARMER_CUSTOMER');
    expect(await secureStorage.getAuthStatus()).toBe('PENDING_APPROVAL');

    // 3. Reopen app with a fresh QueryClient -> run real useAuth().sessionQuery hydration
    const reopenPendingQc = new QueryClient();
    const hydratedPending = await hydrateRealAuthSession(reopenPendingQc);
    expect(hydratedPending).toMatchObject({
      token: regAccessToken,
      customerId,
      globalCustomerId,
      dairyId,
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
      status: 'PENDING_APPROVAL',
      identityEstablished: true,
    });

    // 4. Verify initial route & guards send pending Farmer to /(onboarding)/pending-approval and block /(main) and /(staff)
    expect(resolveInitialAuthDestination(hydratedPending)).toBe('/(onboarding)/pending-approval');
    expect(canAccessRouteGroup(hydratedPending, '(main)')).toBe(false);
    expect(canAccessRouteGroup(hydratedPending, '(staff)')).toBe(false);
    expect(evaluateRouteAccess(hydratedPending, ['(onboarding)', 'pending-approval'])).toMatchObject({
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
    });
    expect(evaluateRouteAccess(hydratedPending, ['(main)'])).toMatchObject({
      allowed: false,
      status: 'WRONG_ACTOR_GROUP',
      redirectTo: '/(onboarding)/pending-approval',
    });

    // Render MainTabsLayout with pending session -> must redirect to pending-approval, never mount tabs
    const authSpy = jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: hydratedPending,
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
    const pendingMainHtml = renderToStaticMarkup(<MainTabsLayout />);
    expect(pendingMainHtml).toContain('data-href="/(onboarding)/pending-approval"');
    expect(pendingMainHtml).not.toContain('expo-tabs');
    authSpy.mockRestore();

    // 5. Dairy Admin approves registration -> status poll updates persisted session status -> Approved Farmer reaches /(main)
    jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        status: 'APPROVED',
        registrationStatus: 'APPROVED',
        assignedDairyName: 'Sahyadri Cooperative Dairy',
        customerCode: 'F-042',
        fullName: 'Suresh Jadhav',
      },
    } as any);

    const pollingHook = captureRegistrationHook(reopenPendingQc, true);
    const statusRes = await pollingHook.refetchStatus();
    expect(statusRes.data?.status).toBe('APPROVED');
    expect(await secureStorage.getAuthStatus()).toBe('APPROVED');

    // Simulate reopening after approval with fresh QueryClient
    const reopenApprovedQc = new QueryClient();
    const hydratedApproved = await hydrateRealAuthSession(reopenApprovedQc);
    expect(hydratedApproved).toMatchObject({
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
      status: 'APPROVED',
      identityEstablished: true,
    });
    expect(resolveInitialAuthDestination(hydratedApproved)).toBe('/(main)');
    expect(canAccessRouteGroup(hydratedApproved, '(main)')).toBe(true);
    expect(canAccessRouteGroup(hydratedApproved, '(staff)')).toBe(false);
    expect(evaluateRouteAccess(hydratedApproved, ['(main)'])).toMatchObject({
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
    });

    const approvedAuthSpy = jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: hydratedApproved,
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
    const approvedMainHtml = renderToStaticMarkup(<MainTabsLayout />);
    expect(approvedMainHtml).toContain('expo-tabs');
    expect(approvedMainHtml).not.toContain('expo-redirect');
    approvedAuthSpy.mockRestore();

    regQc.clear();
    reopenPendingQc.clear();
    reopenApprovedQc.clear();
  });

  it('rejects non-customer/inconsistent registration tokens and keeps corrupted or mismatched sessions fail-closed', async () => {
    const dairyId = '11111111-1111-4111-8111-111111111111';
    const customerId = '22222222-2222-4222-8222-222222222222';

    // 1. Registration response returning a STAFF JWT must fail closed and persist nothing
    const staffToken = createJwt({
      userId: customerId,
      organizationId: dairyId,
      actorType: 'STAFF',
      role: 'ACCOUNTANT',
    });
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        customerUuid: customerId,
        status: 'PENDING_APPROVAL',
        biometricEnrolled: true,
        accessToken: staffToken,
        refreshToken: staffToken,
      },
    } as any);

    const qc = new QueryClient();
    const regHook = captureRegistrationHook(qc, false);
    await expect(
      regHook.register({
        selectedDairyId: dairyId,
        fullName: 'Tampered Role',
        village: 'Manchar',
        milkSupplyType: 'COW',
        biometricConsent: true,
        faceTemplate: {
          modelVersion: 'sface_int8_2021dec',
          embedding: makeEmbedding(),
          confidence: 0.92,
        },
      })
    ).rejects.toThrow(/non-customer or inconsistent/i);
    expect(await secureStorage.getAccessToken()).toBeNull();
    expect(await (secureStorage as any).getRawActorType()).toBeNull();

    // 2. Corrupted actorType in storage with valid Farmer JWT -> fail closed on hydration & route guard
    const validFarmerJwt = createJwt({
      userId: customerId,
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
    });
    store.dfarm_access_token = validFarmerJwt;
    store.dfarm_auth_status = 'PENDING_APPROVAL';
    store.dfarm_actor_type = 'CORRUPT_ACTOR';
    store.dfarm_user_role = 'FARMER_CUSTOMER';

    const corruptQc = new QueryClient();
    const corruptSession = await hydrateRealAuthSession(corruptQc);
    expect(corruptSession.actorType).toBe('INVALID');
    expect(corruptSession.identityEstablished).toBe(false);
    expect(resolveInitialAuthDestination(corruptSession)).toBe('/(auth)/unified-login');
    expect(canAccessRouteGroup(corruptSession, '(main)')).toBe(false);
    expect(evaluateRouteAccess(corruptSession, ['(onboarding)', 'pending-approval'])).toMatchObject({
      allowed: false,
      status: 'WRONG_ACTOR_GROUP',
      redirectTo: '/(auth)/unified-login',
    });

    // 3. Mismatched JWT role (GUEST_FARMER) vs persisted FARMER_CUSTOMER -> fail closed
    const guestJwt = createJwt({
      userId: 'unregistered:+919999999999',
      actorType: 'CUSTOMER',
      role: 'GUEST_FARMER',
    });
    expect(
      resolveHydratedSessionIdentity({
        token: guestJwt,
        storedActorType: 'CUSTOMER',
        storedRole: 'FARMER_CUSTOMER',
      })
    ).toEqual({
      actorType: null,
      role: null,
      identityEstablished: false,
    });

    // 4. Missing actorType with ACCOUNTANT role -> denied
    store.dfarm_access_token = createJwt({
      userId: 'staff-1',
      actorType: 'STAFF',
      role: 'ACCOUNTANT',
    });
    delete store.dfarm_actor_type;
    store.dfarm_user_role = 'ACCOUNTANT';
    store.dfarm_auth_status = 'APPROVED';

    const missingActorQc = new QueryClient();
    const missingActorSession = await hydrateRealAuthSession(missingActorQc);
    expect(missingActorSession.actorType).toBeNull();
    expect(missingActorSession.identityEstablished).toBe(false);
    expect(resolveInitialAuthDestination(missingActorSession)).toBe('/(auth)/unified-login');
    expect(canAccessRouteGroup(missingActorSession, '(main)')).toBe(false);
    expect(canAccessRouteGroup(missingActorSession, '(staff)')).toBe(false);

    qc.clear();
    corruptQc.clear();
    missingActorQc.clear();
  });
});
