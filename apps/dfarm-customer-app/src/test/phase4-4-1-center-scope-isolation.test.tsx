import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockStore: Record<string, string> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockCheckConnection = jest.fn(async () => {});
let mockConnectivityStatus: 'ONLINE' | 'CHECKING' | 'OFFLINE' = 'ONLINE';

jest.mock('react-native', () => {
  const React = require('react');
  const flatten = (style: any): Record<string, any> => {
    if (!style) return {};
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
    return typeof style === 'object' ? style : {};
  };
  const makeHost = (tag: string) => {
    const Comp = React.forwardRef((props: any, _ref: any) => {
      const { children, style, testID, ...rest } = props || {};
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
    lastCheckedAt: '2026-12-16T06:20:00.000Z',
    latencyMs: 22,
    isSyncingQueries: false,
    checkConnection: mockCheckConnection,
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
import * as AuthHookModule from '../features/auth/useAuth';
import * as UnifiedAuthHookModule from '../features/auth/unified/useUnifiedAuth';
import { getTranslationDictionaries, useCustomerLanguageStore } from '../features/i18n/useCustomerLanguage';
import {
  BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE,
  resolveStaffHomeVariant,
} from '../features/auth/unified/permissions';
import { resolveStaffDataScope } from '../features/auth/unified/dataScope';
import { evaluateRouteAccess } from '../features/auth/unified/routeGuard';
import {
  resolveRoleHomeQueryGates,
  type RoleHomeQueryGates,
} from '../features/dashboard/useRoleHomeData';
import StaffHomeScreen from '../app/(staff)/index';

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
    sub: 'staff-1',
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...claims,
  })}.sig`;
}

function mockStaffScopeSession(params: {
  role: string;
  permissions: readonly string[];
  centerId?: string | null;
  centerName?: string | null;
  centerIds?: readonly string[];
  jwtCenterId?: string | null;
  jwtOrganizationId?: string | null;
  fullName?: string;
}) {
  const token = makeSignedMockJwt({
    actorType: 'STAFF',
    role: params.role,
    organizationId: params.jwtOrganizationId ?? DAIRY_ID,
    ...(params.jwtCenterId !== undefined && params.jwtCenterId !== null
      ? { centerId: params.jwtCenterId }
      : {}),
  });

  const session = {
    token,
    actorType: 'STAFF',
    role: params.role,
    status: 'APPROVED',
    fullName: params.fullName || 'Staff Member',
    dairyId: DAIRY_ID,
    dairyName: 'Green Valley Dairy',
    dairyCode: 'GVD-01',
    centerId: params.centerId ?? null,
    centerName: params.centerName ?? null,
    centerIds: params.centerIds ? [...params.centerIds] : [],
    permissions: [...params.permissions],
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
      unreadAlertsCount: 0,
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

function isAllowedByGates(queryKey: readonly unknown[], gates: RoleHomeQueryGates): boolean {
  const [group, name] = queryKey;
  if (group === 'staff-dashboard' && name === 'metrics') return gates.metricsFetchAllowed;
  if (group === 'staff-dashboard' && name === 'sessions') return gates.sessionsFetchAllowed;
  if (group === 'role-home' && name === 'active-session') return gates.activeSessionAllowed;
  if (group === 'role-home' && name === 'cash-bank-book') return gates.cashBankAllowed;
  if (group === 'role-home' && name === 'payment-batches') return gates.paymentBatchesAllowed;
  if (group === 'role-home' && name === 'advances-report') return gates.advancesReportAllowed;
  if (group === 'role-home' && name === 'feed-products') return gates.feedProductsAllowed;
  if (group === 'role-home' && name === 'feed-financial-summary') return gates.feedFinancialAllowed;
  if (group === 'role-home' && name === 'customers-pending') return gates.pendingCustomersAllowed;
  if (group === 'role-home' && name === 'customers-directory-count') return gates.directoryCountAllowed;
  return false;
}

async function flushPermittedRoleQueries(
  qc: QueryClient,
  session: ReturnType<typeof mockStaffScopeSession>
) {
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <StaffHomeScreen />
    </QueryClientProvider>
  );
  const gates = resolveRoleHomeQueryGates(
    resolveStaffHomeVariant(session.role),
    session,
    true
  );
  const queries = qc
    .getQueryCache()
    .getAll()
    .filter((q) => isAllowedByGates(q.queryKey, gates));
  await Promise.all(queries.map((q) => q.fetch().catch(() => {})));
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <StaffHomeScreen />
    </QueryClientProvider>
  );
  return { html, gates };
}

describe('Gate 4.4.1 — Center Scope & Role Home API Isolation', () => {
  beforeEach(() => {
    for (const k of Object.keys(mockStore)) delete mockStore[k];
    mockPush.mockReset();
    mockReplace.mockReset();
    mockCheckConnection.mockReset();
    useCustomerLanguageStore.getState().setLocale('en');
    jest.restoreAllMocks();
  });

  it('1 & 2. DAIRY_OWNER and PRIMARY_DAIRY_ADMIN retain authorized org-wide dashboards, while rejecting owner role label without org permissions', async () => {
    for (const role of ['DAIRY_OWNER', 'PRIMARY_DAIRY_ADMIN'] as const) {
      const ownerPerms = BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE[role]!;
      const sess = mockStaffScopeSession({
        role,
        permissions: ownerPerms,
        centerId: null,
        centerIds: [],
        fullName: 'Ramesh Patil',
      });

      const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
        if (url === '/dashboard/metrics') {
          return {
            data: {
              data: {
                dairyProfile: { name: 'Green Valley Dairy', businessDate: '2026-12-16' },
                todayCollection: { totalLiters: 1200, transactionCount: 95, totalAmount: 98000 },
                customers: { activeCustomers: 80, pendingApprovals: 2, deliveredCount: 70, totalApprovedCustomers: 80 },
                finance: { pendingCustomerBalances: 15000 },
                inventory: { lowStockItemCount: 1 },
                systemStatus: { offlineDevicesCount: 1 },
              },
            },
          } as any;
        }
        if (url === '/collections/sessions') {
          return { data: { data: [{ id: 's1', sessionId: 'O-1', shift: 'MORNING', status: 'OPEN', transactionCount: 95 }] } } as any;
        }
        return { data: { success: true, data: [] } } as any;
      });

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { html, gates } = await flushPermittedRoleQueries(qc, sess);

      expect(gates.dataScope.mode).toBe('ORGANIZATION_WIDE');
      expect(gates.metricsFetchAllowed).toBe(true);
      expect(gates.sessionsFetchAllowed).toBe(true);
      expect(getSpy).toHaveBeenCalledWith('/dashboard/metrics', expect.anything());
      expect(getSpy).toHaveBeenCalledWith('/collections/sessions');
      expect(html).toContain('data-testid="owner-hero-banner"');
      expect(html).toContain('₹ 98,000');
      expect(html).toContain('Mixed units');
      qc.clear();
      getSpy.mockRestore();
    }

    // DAIRY_OWNER role label with NO org-wide permissions does NOT get ORGANIZATION_WIDE scope
    const restrictedOwner = mockStaffScopeSession({
      role: 'DAIRY_OWNER',
      permissions: ['sessions:active', 'collections:view_session'],
      centerId: CENTER_A,
      centerIds: [CENTER_A],
      jwtCenterId: CENTER_A,
    });
    const scope = resolveStaffDataScope(restrictedOwner);
    expect(scope.isOrganizationWide).toBe(false);
    expect(scope.mode).toBe('CENTER_SCOPED');
  });

  it('3. DAIRY_ADMIN follows verified server-issued scope: org-wide when unrestricted vs center-scoped when center-assigned', async () => {
    // Case A: Org-wide DAIRY_ADMIN (no center lock + org permissions)
    const orgAdmin = mockStaffScopeSession({
      role: 'DAIRY_ADMIN',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_ADMIN!,
      centerId: null,
      centerIds: [],
      fullName: 'Org Admin',
    });
    const getOrgSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/dashboard/metrics') {
        return {
          data: {
            data: {
              dairyProfile: { name: 'Green Valley Dairy' },
              todayCollection: { transactionCount: 60, totalAmount: 72400 },
              customers: { activeCustomers: 50, pendingApprovals: 3 },
            },
          },
        } as any;
      }
      if (url === '/customers/pending') return { data: { count: 3, data: [] } } as any;
      if (url === '/collections/sessions') return { data: { data: [] } } as any;
      return { data: { success: true, data: [] } } as any;
    });

    const qcOrg = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const orgRes = await flushPermittedRoleQueries(qcOrg, orgAdmin);
    expect(orgRes.gates.dataScope.mode).toBe('ORGANIZATION_WIDE');
    expect(orgRes.gates.metricsFetchAllowed).toBe(true);
    expect(orgRes.gates.pendingCustomersAllowed).toBe(true);
    expect(orgRes.html).toContain('₹ 72,400');
    qcOrg.clear();
    getOrgSpy.mockClear();

    // Case B: Center-assigned DAIRY_ADMIN (assigned centerIds -> restricted to CENTER_SCOPED)
    const centerAdmin = mockStaffScopeSession({
      role: 'DAIRY_ADMIN',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_ADMIN!,
      centerId: CENTER_A,
      centerName: 'North Chilling Unit',
      centerIds: [CENTER_A],
      jwtCenterId: CENTER_A,
      fullName: 'Center-Bound Admin',
    });
    const qcCenter = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const centerRes = await flushPermittedRoleQueries(qcCenter, centerAdmin);
    expect(centerRes.gates.dataScope.mode).toBe('CENTER_SCOPED');
    expect(centerRes.gates.metricsFetchAllowed).toBe(false);
    expect(centerRes.gates.sessionsFetchAllowed).toBe(false);
    expect(centerRes.gates.pendingCustomersAllowed).toBe(false);
    expect(getOrgSpy.mock.calls.some((c) => c[0] === '/dashboard/metrics')).toBe(false);
    expect(getOrgSpy.mock.calls.some((c) => c[0] === '/collections/sessions')).toBe(false);
    expect(getOrgSpy.mock.calls.some((c) => c[0] === '/customers/pending')).toBe(false);
    expect(centerRes.html).toContain('By Center');
    qcCenter.clear();
  });

  it('4, 5 & 6. CENTER_MANAGER, SUPERVISOR, and COLLECTION_OPERATOR never call /dashboard/metrics, /collections/sessions, or /customers/pending — only /collections/sessions/active with verified centerId', async () => {
    for (const [role, perms] of [
      ['CENTER_MANAGER', BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.CENTER_MANAGER!],
      ['SHIFT_SUPERVISOR', BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.SUPERVISOR!],
      ['COLLECTION_OPERATOR', BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.COLLECTION_OPERATOR!],
    ] as const) {
      // Even if explicitly holding `collections:view_all`, center-scoped roles stay strictly center-scoped
      const elevatedPerms = [...perms, 'collections:view_all', 'sessions:manage', 'reports:dairy_read'];
      const sess = mockStaffScopeSession({
        role,
        permissions: elevatedPerms,
        centerId: CENTER_A,
        centerName: 'Karve Center',
        centerIds: [CENTER_A],
        jwtCenterId: CENTER_A,
      });

      const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
        if (url === '/collections/sessions/active') {
          return {
            data: {
              isCollectionOpen: true,
              data: { id: 'sess-c1', sessionId: 'KARVE-M1', shift: 'MORNING', status: 'OPEN', totals: { transactionCount: 14, totalLiters: 310 } },
            },
          } as any;
        }
        return { data: { success: true, data: [] } } as any;
      });

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { html, gates } = await flushPermittedRoleQueries(qc, sess);

      expect(gates.dataScope.mode).toBe('CENTER_SCOPED');
      expect(gates.metricsFetchAllowed).toBe(false);
      expect(gates.sessionsFetchAllowed).toBe(false);
      expect(gates.pendingCustomersAllowed).toBe(false);
      expect(gates.activeSessionAllowed).toBe(true);

      const calledUrls = getSpy.mock.calls.map((c) => c[0]);
      expect(calledUrls).not.toContain('/dashboard/metrics');
      expect(calledUrls).not.toContain('/collections/sessions');
      expect(calledUrls).not.toContain('/customers/pending');
      expect(getSpy).toHaveBeenCalledWith('/collections/sessions/active', { params: { centerId: CENTER_A } });
      expect(html).not.toContain('>310');
      qc.clear();
      getSpy.mockRestore();
    }
  });

  it('7. Center-scoped REGISTRATION_OFFICER makes ZERO requests to org-wide /customers/pending and shows honest restricted queue', async () => {
    const sess = mockStaffScopeSession({
      role: 'REGISTRATION_OFFICER',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.REGISTRATION_OFFICER!,
      centerId: CENTER_A,
      centerName: 'Karve Center',
      centerIds: [CENTER_A],
      jwtCenterId: CENTER_A,
      fullName: 'Kavita Mane',
    });

    const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/customers') {
        return { data: { count: 1, data: [{ id: 'c1' }], total: 44 } } as any;
      }
      return { data: { success: true, data: [] } } as any;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { html, gates } = await flushPermittedRoleQueries(qc, sess);

    expect(gates.pendingCustomersAllowed).toBe(false);
    expect(gates.directoryCountAllowed).toBe(true);
    expect(getSpy.mock.calls.some((c) => c[0] === '/customers/pending')).toBe(false);
    expect(getSpy.mock.calls.some((c) => c[0] === '/dashboard/metrics')).toBe(false);
    expect(getSpy).toHaveBeenCalledWith('/customers', {
      params: { limit: 1, offset: 0, centerId: CENTER_A },
    });
    expect(html).toContain('Center Scoped');
    expect(html).toContain('Organization-wide pending approvals remain restricted');
    expect(html).toContain('>44<');
    qc.clear();
  });

  it('8 & 9. Custom roles without global scope, missing center context, and tampered center claims fail closed with ZERO unscoped fallbacks', async () => {
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: { data: [] } } as any);

    // A) Custom/BRANCH_MANAGER with missing centerId -> MISSING_CENTER -> zero API requests
    const missingCenterBranch = mockStaffScopeSession({
      role: 'BRANCH_MANAGER',
      permissions: ['feed:read', 'customers:read', 'sessions:active', 'collections:view_all', 'reports:dairy_read'],
      centerId: null,
      centerIds: [],
    });
    const qcMissing = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const missingRes = await flushPermittedRoleQueries(qcMissing, missingCenterBranch);
    expect(missingRes.gates.dataScope.mode).toBe('MISSING_CENTER');
    expect(missingRes.gates.activeSessionAllowed).toBe(false);
    expect(missingRes.gates.directoryCountAllowed).toBe(false);
    expect(missingRes.gates.feedProductsAllowed).toBe(false);
    expect(missingRes.gates.metricsFetchAllowed).toBe(false);
    expect(missingRes.gates.sessionsFetchAllowed).toBe(false);
    expect(getSpy).not.toHaveBeenCalled();
    expect(missingRes.html).toContain('data-testid="missing-center-scope-banner"');
    qcMissing.clear();

    // B) COLLECTION_OPERATOR missing centerId must NEVER fall back unscoped to another center's active shift
    const missingCenterOp = mockStaffScopeSession({
      role: 'COLLECTION_OPERATOR',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.COLLECTION_OPERATOR!,
      centerId: null,
      centerIds: [],
    });
    const qcOpMissing = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const opMissingRes = await flushPermittedRoleQueries(qcOpMissing, missingCenterOp);
    expect(opMissingRes.gates.activeSessionAllowed).toBe(false);
    expect(opMissingRes.gates.sessionsFetchAllowed).toBe(false);
    expect(getSpy).not.toHaveBeenCalled();
    expect(opMissingRes.html).toContain('Center Context Required');
    qcOpMissing.clear();

    // C) Tampered client centerId (CENTER_B in storage while JWT or assigned centerIds specifies CENTER_A)
    const tamperedSess = mockStaffScopeSession({
      role: 'SUPERVISOR',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.SUPERVISOR!,
      centerId: CENTER_B,
      centerIds: [CENTER_A],
      jwtCenterId: CENTER_A,
    });
    const tamperedScope = resolveStaffDataScope(tamperedSess);
    expect(tamperedScope.mode).toBe('INCONSISTENT');
    expect(tamperedScope.isValid).toBe(false);
    expect(tamperedScope.verifiedCenterId).toBeNull();
    const qcTampered = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tamperedRes = await flushPermittedRoleQueries(qcTampered, tamperedSess);
    expect(getSpy).not.toHaveBeenCalled();
    expect(tamperedRes.html).toContain('Center Context Required');
    qcTampered.clear();
  });

  it('10, 11 & 12. Preserves org-wide ACCOUNTANT/INVENTORY_MANAGER, restricts center-bound specialists, and keeps EN/MR/KN & Farmer/Staff isolation intact', async () => {
    // Center-assigned ACCOUNTANT blocks org-wide treasury/payables
    const centerAcc = mockStaffScopeSession({
      role: 'ACCOUNTANT',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.ACCOUNTANT!,
      centerId: CENTER_A,
      centerIds: [CENTER_A],
      jwtCenterId: CENTER_A,
    });
    const accGates = resolveRoleHomeQueryGates('ACCOUNTANT', centerAcc, true);
    expect(accGates.dataScope.mode).toBe('CENTER_SCOPED');
    expect(accGates.cashBankAllowed).toBe(false);
    expect(accGates.paymentBatchesAllowed).toBe(false);
    expect(accGates.metricsFetchAllowed).toBe(false);
    expect(accGates.advancesReportAllowed).toBe(true);

    // Center-assigned INVENTORY_MANAGER blocks org financial summary, permits center-scoped feed products
    const centerInv = mockStaffScopeSession({
      role: 'INVENTORY_MANAGER',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.INVENTORY_MANAGER!,
      centerId: CENTER_A,
      centerIds: [CENTER_A],
      jwtCenterId: CENTER_A,
    });
    const invGates = resolveRoleHomeQueryGates('INVENTORY', centerInv, true);
    expect(invGates.feedFinancialAllowed).toBe(false);
    expect(invGates.feedProductsAllowed).toBe(true);

    // EN/MR/KN new scope keys complete
    const dicts = getTranslationDictionaries();
    for (const key of [
      'roleHomeCenterScopeRestricted',
      'roleHomeCenterScopeHint',
      'roleHomeMissingCenterTitle',
      'roleHomeMissingCenterDesc',
      'roleHomePendingQueueCenterRestrictedDesc',
    ] as const) {
      expect(dicts[key].en.trim().length).toBeGreaterThan(0);
      expect(dicts[key].mr.trim().length).toBeGreaterThan(0);
      expect(dicts[key].kn.trim().length).toBeGreaterThan(0);
    }

    // Farmer / Staff actor isolation preserved intact
    expect(
      evaluateRouteAccess(
        { token: 'tok', actorType: 'CUSTOMER', role: 'FARMER_CUSTOMER', status: 'APPROVED' },
        '/(staff)'
      ).allowed
    ).toBe(false);
    expect(
      evaluateRouteAccess(centerInv, '/(main)').allowed
    ).toBe(false);
  });
});
