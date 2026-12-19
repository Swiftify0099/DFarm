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
    lastCheckedAt: '2026-12-16T05:30:00.000Z',
    latencyMs: mockConnectivityStatus === 'ONLINE' ? 24 : null,
    isSyncingQueries: false,
    checkConnection: mockCheckConnection,
  }),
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

import { apiClient } from '../services/api-client';
import * as AuthHookModule from '../features/auth/useAuth';
import * as UnifiedAuthHookModule from '../features/auth/unified/useUnifiedAuth';
import * as LanguageModule from '../features/i18n/useCustomerLanguage';
const { getTranslationDictionaries, useCustomerLanguageStore } = LanguageModule;
import {
  BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE,
  resolveStaffHomeVariant,
} from '../features/auth/unified/permissions';
import {
  parseActiveSessionPayload,
  parseAdvancesReportPayload,
  parseCashBankBookPayload,
  parseCustomerDirectoryCountPayload,
  parseFeedFinancialSummaryPayload,
  parseFeedProductsPayload,
  parsePaymentBatchesPayload,
  parsePendingCustomersPayload,
  resolveRoleHomeQueryGates,
  type RoleHomeQueryGates,
} from '../features/dashboard/useRoleHomeData';
import StaffHomeScreen from '../app/(staff)/index';

const DAIRY_ID = '11111111-1111-4111-8111-111111111111';

function mockStaffAuthSession(
  role: string,
  permissions: readonly string[],
  fullName = 'Sunita Kulkarni',
  centerName: string | null = 'Karve Center'
) {
  const session = {
    token: 'staff-jwt-tok',
    actorType: 'STAFF',
    role,
    status: 'APPROVED',
    fullName,
    dairyId: DAIRY_ID,
    dairyName: 'Green Valley Dairy',
    dairyCode: 'GVD-01',
    centerId: centerName ? '22222222-2222-4222-8222-222222222222' : null,
    centerName,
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
      unreadAlertsCount: 1,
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

function isQueryAllowedByGates(queryKey: readonly unknown[], gates: RoleHomeQueryGates): boolean {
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

async function flushAllActiveQueries(qc: QueryClient, session: ReturnType<typeof mockStaffAuthSession>) {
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
    .filter((q) => isQueryAllowedByGates(q.queryKey, gates));
  await Promise.all(queries.map((q) => q.fetch().catch(() => {})));
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <StaffHomeScreen />
    </QueryClientProvider>
  );
}

describe('Phase 4.4 — Role-Specific Home Screens & Strict Permission Isolation', () => {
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

  it('maps every backend staff role cleanly to its presentation variant without granting permissions', () => {
    expect(resolveStaffHomeVariant('PRIMARY_DAIRY_ADMIN')).toBe('OWNER');
    expect(resolveStaffHomeVariant('DAIRY_OWNER')).toBe('OWNER');
    expect(resolveStaffHomeVariant('DAIRY_ADMIN')).toBe('MANAGER');
    expect(resolveStaffHomeVariant('CENTER_MANAGER')).toBe('MANAGER');
    expect(resolveStaffHomeVariant('SUPERVISOR')).toBe('SUPERVISOR');
    expect(resolveStaffHomeVariant('SHIFT_SUPERVISOR')).toBe('SUPERVISOR');
    expect(resolveStaffHomeVariant('ACCOUNTANT')).toBe('ACCOUNTANT');
    expect(resolveStaffHomeVariant('COLLECTION_OPERATOR')).toBe('OPERATOR');
    expect(resolveStaffHomeVariant('INVENTORY_MANAGER')).toBe('INVENTORY');
    expect(resolveStaffHomeVariant('REGISTRATION_OFFICER')).toBe('REGISTRATION');
    expect(resolveStaffHomeVariant('BRANCH_MANAGER')).toBe('CUSTOM');
    expect(resolveStaffHomeVariant('UNKNOWN_ROLE')).toBe('CUSTOM');
  });

  it('parses all role-home backend payloads safely with unit-consistency enforcement and zero fabrication', () => {
    const active = parseActiveSessionPayload({
      success: true,
      isCollectionOpen: true,
      data: {
        id: 'sess-1',
        sessionId: 'SHIFT-M-1',
        date: '2026-12-16',
        shift: 'MORNING',
        status: 'OPEN',
        totals: { totalLiters: 420, transactionCount: 18, totalAmount: 21500 },
      },
      schedule: { nextWindowLabel: '16:00 - 20:00' },
    });
    expect(active.isCollectionOpen).toBe(true);
    expect(active.activeSession?.transactionCount).toBe(18);
    expect(active.activeSession?.isQuantityAggregateSafe).toBe(false);
    expect(active.activeSession?.totalQuantity).toBeNull();
    expect(active.nextWindowLabel).toBe('16:00 - 20:00');

    const cashBook = parseCashBankBookPayload({
      data: {
        summary: {
          totalCashIn: 50000,
          totalCashOut: 12000,
          netCashBalance: 38000,
          totalBankIn: 140000,
          totalBankOut: 20000,
          netBankBalance: 120000,
          netCombinedCashAndBank: 158000,
        },
      },
    });
    expect(cashBook.netCashBalance).toBe(38000);
    expect(cashBook.netBankBalance).toBe(120000);
    expect(cashBook.netCombinedCashAndBank).toBe(158000);

    const batches = parsePaymentBatchesPayload({
      data: [
        { id: 'b1', batchNumber: 'PB-101', status: 'DRAFT', totalAmount: 42000 },
        { id: 'b2', batchNumber: 'PB-100', status: 'COMPLETED', totalAmount: 98000 },
      ],
    });
    expect(batches.totalBatches).toBe(2);
    expect(batches.pendingCount).toBe(1);
    expect(batches.pendingTotalAmount).toBe(42000);

    const advances = parseAdvancesReportPayload({
      data: {
        summary: {
          activeCount: 4,
          pendingApprovalCount: 1,
          totalActiveOutstanding: 29500,
        },
      },
    });
    expect(advances.activeCount).toBe(4);
    expect(advances.totalActiveOutstanding).toBe(29500);

    const feedProds = parseFeedProductsPayload({
      count: 2,
      data: [
        { id: 'p1', name: 'Dairy Gold Pellets', code: 'DGP-50', currentStock: 6, minimumStockLevel: 10, baseUnit: 'bag', status: 'ACTIVE' },
        { id: 'p2', name: 'Mineral Mixture', code: 'MM-5', currentStock: 25, minimumStockLevel: 5, baseUnit: 'kg', status: 'ACTIVE' },
      ],
    });
    expect(feedProds.totalProducts).toBe(2);
    expect(feedProds.lowStockCount).toBe(1);
    expect(feedProds.lowStockItems[0]).toMatchObject({
      name: 'Dairy Gold Pellets',
      currentStock: 6,
      baseUnit: 'bag',
    });

    const feedFin = parseFeedFinancialSummaryPayload({
      data: {
        totalProducts: 8,
        lowStockProductsCount: 2,
        totalInventoryValueAtCost: 114000,
        supplierPayableOutstanding: 19200,
        customerFeedOutstandingNet: 14500,
      },
    });
    expect(feedFin.totalInventoryValueAtCost).toBe(114000);

    const pending = parsePendingCustomersPayload({
      count: 1,
      data: [{ id: 'c1', fullName: 'Savita Deshmukh', farmerCode: 'F-044', phone: '9822114455', status: 'PENDING_APPROVAL' }],
    });
    expect(pending.count).toBe(1);
    expect(pending.items[0].phoneMasked).toBe('***4455');

    expect(parseCustomerDirectoryCountPayload({ count: 1, data: [{}], total: 92 }).totalRegisteredFarmers).toBe(92);
  });

  it('CENTER_MANAGER is strictly center-scoped (no unscoped /dashboard/metrics, /collections/sessions, or /customers/pending) while org DAIRY_ADMIN retains metrics', async () => {
    // 1. Center-scoped CENTER_MANAGER: ZERO org-wide calls, active center session works
    const centerMgrSess = mockStaffAuthSession(
      'CENTER_MANAGER',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.CENTER_MANAGER!,
      'Prakash Shinde',
      'Karve Center'
    );
    const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/collections/sessions/active') {
        return {
          data: {
            isCollectionOpen: true,
            data: { id: 's1', sessionId: 'CM-01', shift: 'MORNING', status: 'OPEN', totals: { transactionCount: 18 } },
          },
        } as any;
      }
      return { data: { success: true, data: [] } } as any;
    });

    const qcCenter = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const centerHtml = await flushAllActiveQueries(qcCenter, centerMgrSess);
    expect(centerHtml).toContain('data-testid="role-home-manager"');
    expect(centerHtml).toContain('By Center');
    expect(centerHtml).toContain('Org-wide metrics hidden');
    expect(centerHtml).toContain('CM-01');
    expect(getSpy.mock.calls.some((c) => c[0] === '/dashboard/metrics')).toBe(false);
    expect(getSpy.mock.calls.some((c) => c[0] === '/collections/sessions')).toBe(false);
    expect(getSpy.mock.calls.some((c) => c[0] === '/customers/pending')).toBe(false);
    expect(getSpy.mock.calls.some((c) => c[0] === '/ledger/advances/report')).toBe(false);
    expect(centerHtml).not.toContain('data-testid="command-tile-settings"');
    qcCenter.clear();
    getSpy.mockClear();

    // 2. Org-wide DAIRY_ADMIN (no single-center restriction): retains mixed-unit guarded metrics
    const orgMgrSess = mockStaffAuthSession(
      'DAIRY_ADMIN',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_ADMIN!,
      'Prakash Shinde',
      null
    );
    jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/dashboard/metrics') {
        return {
          data: {
            data: {
              dairyProfile: { name: 'Green Valley Dairy', businessDate: '2026-12-16' },
              todayCollection: { totalLiters: 880, transactionCount: 41, totalAmount: 54200 },
              customers: { activeCustomers: 48, pendingApprovals: 3, deliveredCount: 39, totalApprovedCustomers: 48 },
              finance: { pendingCustomerBalances: 12000 },
              inventory: { lowStockItemCount: 1 },
              systemStatus: { offlineDevicesCount: 1 },
            },
          },
        } as any;
      }
      if (url === '/collections/sessions') {
        return {
          data: {
            data: [{ id: 's1', sessionId: 'CM-01', date: '2026-12-16', shift: 'MORNING', status: 'OPEN', transactionCount: 41 }],
          },
        } as any;
      }
      if (url === '/customers/pending') {
        return { data: { count: 3, data: [] } } as any;
      }
      return { data: { success: true, data: [] } } as any;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = await flushAllActiveQueries(qc, orgMgrSess);

    expect(html).toContain('data-testid="role-home-manager"');
    expect(html).toContain('Center Operations');
    expect(html).toContain('Prakash Shinde');
    expect(html).toContain('Mixed units');
    expect(html).not.toContain('880 L');
    expect(html).not.toContain('880 kg');
    expect(html).toContain('₹ 54,200');
    expect(html).toContain('Pending Approvals');
    expect(html).toContain('>3<');
    expect(html).toContain('Devices Not Online');
    expect(html).not.toContain('data-testid="command-tile-settings"');

    // Authorized tile click triggers guarded navigation
    capturedHandlers.get('command-tile-milk-collection')?.();
    expect(mockPush).toHaveBeenCalledWith('/(staff)/module/milk-collection');
    qc.clear();
  });

  it('SUPERVISOR renders Shift Supervision Home with mixed-unit guard and zero fabricated exception counts', async () => {
    const sess = mockStaffAuthSession(
      'SHIFT_SUPERVISOR',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.SUPERVISOR!,
      'Mahesh Jadhav'
    );
    jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/collections/sessions/active') {
        return {
          data: {
            isCollectionOpen: true,
            data: {
              id: 'sup-s1',
              sessionId: 'EV-02',
              date: '2026-12-16',
              shift: 'EVENING',
              status: 'OPEN',
              totals: { totalLiters: 540, transactionCount: 22, totalAmount: 27400 },
            },
          },
        } as any;
      }
      if (url === '/collections/sessions') {
        return {
          data: {
            data: [{ id: 'sup-s1', sessionId: 'EV-02', date: '2026-12-16', shift: 'EVENING', status: 'OPEN', transactionCount: 22 }],
          },
        } as any;
      }
      return { data: { success: true, data: [] } } as any;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = await flushAllActiveQueries(qc, sess);

    expect(html).toContain('data-testid="role-home-supervisor"');
    expect(html).toContain('Shift Supervision');
    expect(html).toContain('Shift Status');
    expect(html).toContain('Open');
    expect(html).toContain('Shift Entries');
    expect(html).toContain('>22<');
    expect(html).toContain('Mixed units');
    expect(html).not.toContain('540 L');
    expect(html).not.toContain('540 kg');
    expect(html).toContain('Detailed quality &amp; manual-review queues open inside Milk Collection &amp; Farmers when permitted.');
    expect(html).not.toContain('data-testid="command-tile-settings"');
    qc.clear();
  });

  it('ACCOUNTANT renders Finance Desk using Cash/Bank, Payables, Batches, and Advances — and denies when finance permissions are absent', async () => {
    const sess = mockStaffAuthSession(
      'ACCOUNTANT',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.ACCOUNTANT!,
      'Vidya Joshi',
      null
    );
    const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/reports/cash-bank-book') {
        return {
          data: {
            data: {
              summary: {
                netCashBalance: 32500,
                netBankBalance: 145000,
                netCombinedCashAndBank: 177500,
              },
            },
          },
        } as any;
      }
      if (url === '/dashboard/metrics') {
        return {
          data: {
            data: {
              dairyProfile: { name: 'Green Valley Dairy' },
              todayCollection: { totalLiters: 0, transactionCount: 15, totalAmount: 61000 },
              customers: { activeCustomers: 40 },
              finance: { pendingCustomerBalances: 89400 },
            },
          },
        } as any;
      }
      if (url === '/payments/batches') {
        return {
          data: {
            count: 2,
            data: [
              { id: 'b1', batchNumber: 'B-09', status: 'DRAFT', totalAmount: 55000 },
              { id: 'b2', batchNumber: 'B-08', status: 'PENDING_APPROVAL', totalAmount: 34400 },
            ],
          },
        } as any;
      }
      if (url === '/ledger/advances/report') {
        return {
          data: {
            data: {
              summary: {
                activeCount: 6,
                pendingApprovalCount: 2,
                totalActiveOutstanding: 24800,
              },
            },
          },
        } as any;
      }
      return { data: { success: true } } as any;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = await flushAllActiveQueries(qc, sess);

    expect(html).toContain('data-testid="role-home-accountant"');
    expect(html).toContain('Cash &amp; Bank Net');
    expect(html).toContain('₹ 1,77,500');
    expect(html).toContain('Farmer Payables');
    expect(html).toContain('₹ 89,400');
    expect(html).toContain('Pending Batches');
    expect(html).toContain('>2<');
    expect(html).toContain('Active Farmer Advances');
    expect(html).toContain('₹ 24,800');
    expect(getSpy.mock.calls.some((c) => c[0] === '/feed/products')).toBe(false);
    qc.clear();

    // Now test ACCOUNTANT role label with ZERO permissions -> zero finance requests issued!
    getSpy.mockClear();
    const blockedSess = mockStaffAuthSession('ACCOUNTANT', [], 'Unpermitted Accountant', null);
    const blockedGetSpy = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: {} } as any);
    blockedGetSpy.mockClear();
    const qcBlocked = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const blockedHtml = await flushAllActiveQueries(qcBlocked, blockedSess);

    expect(blockedGetSpy).not.toHaveBeenCalled();
    expect(blockedHtml).toContain('Restricted');
    expect(blockedHtml).toContain('No Operational Modules Granted');
    expect(blockedHtml).not.toContain('₹ 1,77,500');
    qcBlocked.clear();
  });

  it('COLLECTION_OPERATOR renders Collection Desk CTA without calling /dashboard/metrics or financial APIs', async () => {
    const sess = mockStaffAuthSession(
      'COLLECTION_OPERATOR',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.COLLECTION_OPERATOR!,
      'Ganesh More'
    );
    const gates = resolveRoleHomeQueryGates('OPERATOR', sess, true);
    expect(gates.metricsFetchAllowed).toBe(false);
    expect(gates.sessionsFetchAllowed).toBe(false);
    expect(gates.cashBankAllowed).toBe(false);
    expect(gates.paymentBatchesAllowed).toBe(false);
    expect(gates.advancesReportAllowed).toBe(false);
    expect(gates.pendingCustomersAllowed).toBe(false);
    expect(gates.activeSessionAllowed).toBe(true);

    const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/collections/sessions/active') {
        return {
          data: {
            isCollectionOpen: true,
            data: {
              id: 'op-1',
              sessionId: 'MOR-09',
              date: '2026-12-16',
              shift: 'MORNING',
              status: 'OPEN',
              totals: { totalLiters: 999, transactionCount: 12 },
            },
            schedule: { nextWindowLabel: '16:00 - 20:00' },
          },
        } as any;
      }
      return { data: { success: true, data: [] } } as any;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = await flushAllActiveQueries(qc, sess);

    expect(html).toContain('data-testid="role-home-operator"');
    expect(html).toContain('Collection Desk');
    expect(html).toContain('Start Milk Collection');
    expect(html).toContain('Open Center Scan');
    expect(html).toContain('MORNING · Open');
    expect(html).toContain('>12<');
    expect(html).toContain('Restricted');
    expect(html).toContain('Live check only · Offline queue in Phase 5');
    // Must NEVER expose mixed aggregate liters or call restricted metrics/finance endpoints
    expect(html).not.toContain('>999');
    expect(html).not.toContain('999 L');
    expect(html).not.toContain('999 kg');
    const calledUrls = getSpy.mock.calls.map((c) => c[0]);
    expect(calledUrls).not.toContain('/dashboard/metrics');
    expect(calledUrls).not.toContain('/reports/cash-bank-book');
    expect(calledUrls).not.toContain('/payments/batches');
    expect(calledUrls).not.toContain('/ledger/advances/report');
    expect(calledUrls).not.toContain('/customers/pending');
    expect(html).not.toContain('data-testid="command-tile-billing-payments"');
    qc.clear();
  });

  it('INVENTORY_MANAGER renders Stock Room with real Feed API data, hides financial summary when only feed:sell granted, and handles empty low-stock cleanly', async () => {
    const sess = mockStaffAuthSession(
      'INVENTORY_MANAGER',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.INVENTORY_MANAGER!,
      'Sachin Pawar',
      null
    );
    expect(resolveRoleHomeQueryGates('INVENTORY', sess, true).metricsFetchAllowed).toBe(false);

    const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/feed/products') {
        return {
          data: {
            count: 5,
            data: [
              { id: 'f1', name: 'By-Pass Protein', code: 'BPP-25', currentStock: 4, minimumStockLevel: 8, baseUnit: 'bag', status: 'ACTIVE' },
            ],
          },
        } as any;
      }
      if (url === '/feed/financial-summary') {
        return {
          data: {
            data: {
              totalProducts: 5,
              lowStockProductsCount: 1,
              totalInventoryValueAtCost: 82500,
              supplierPayableOutstanding: 11200,
              customerFeedOutstandingNet: 6400,
            },
          },
        } as any;
      }
      return { data: { success: true } } as any;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = await flushAllActiveQueries(qc, sess);

    expect(html).toContain('data-testid="role-home-inventory"');
    expect(html).toContain('Feed &amp; Stock Room');
    expect(html).toContain('Total Products');
    expect(html).toContain('>5<');
    expect(html).toContain('Low Stock Alerts');
    expect(html).toContain('Stock Value');
    expect(html).toContain('₹ 82,500');
    expect(html).toContain('By-Pass Protein (BPP-25)');
    expect(html).toContain('4 bag');
    expect(getSpy.mock.calls.some((c) => c[0] === '/dashboard/metrics')).toBe(false);
    qc.clear();

    // Center-assigned seller holding only `feed:sell` -> /feed/products?centerId=... allowed, /feed/financial-summary MUST NOT fire!
    getSpy.mockClear();
    const sellSess = mockStaffAuthSession('INVENTORY_MANAGER', ['feed:sell'], 'Counter Seller', 'Karve Center');
    expect(resolveRoleHomeQueryGates('INVENTORY', sellSess, true).feedFinancialAllowed).toBe(false);
    expect(resolveRoleHomeQueryGates('INVENTORY', sellSess, true).feedProductsAllowed).toBe(true);
    const sellOnlySpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/feed/products') {
        return {
          data: {
            count: 3,
            data: [{ id: 'f2', name: 'Mineral Block', currentStock: 20, minimumStockLevel: 5, baseUnit: 'unit', status: 'ACTIVE' }],
          },
        } as any;
      }
      return { data: { success: true } } as any;
    });
    sellOnlySpy.mockClear();
    const qcSell = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const sellHtml = await flushAllActiveQueries(qcSell, sellSess);
    expect(sellOnlySpy.mock.calls.some((c) => c[0] === '/feed/financial-summary')).toBe(false);
    expect(sellOnlySpy.mock.calls.some((c) => c[0] === '/dashboard/metrics')).toBe(false);
    expect(sellHtml).toContain('Restricted');
    expect(sellHtml).toContain('All feed products are above minimum stock levels');
    qcSell.clear();
  });

  it('REGISTRATION_OFFICER renders Registration & Identity Desk without calling /dashboard/metrics, /collections/sessions, or org-wide /customers/pending', async () => {
    const sess = mockStaffAuthSession(
      'REGISTRATION_OFFICER',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.REGISTRATION_OFFICER!,
      'Kavita Mane'
    );
    const regGates = resolveRoleHomeQueryGates('REGISTRATION', sess, true);
    expect(regGates.metricsFetchAllowed).toBe(false);
    expect(regGates.sessionsFetchAllowed).toBe(false);
    expect(regGates.cashBankAllowed).toBe(false);
    expect(regGates.pendingCustomersAllowed).toBe(false);
    expect(regGates.directoryCountAllowed).toBe(true);

    const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/customers') {
        return {
          data: {
            count: 1,
            data: [{ id: 'c1' }],
            total: 104,
          },
        } as any;
      }
      return { data: { success: true } } as any;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = await flushAllActiveQueries(qc, sess);

    expect(html).toContain('data-testid="role-home-registration"');
    expect(html).toContain('Farmer Registration Desk');
    expect(html).toContain('Center Scoped');
    expect(html).toContain('Organization-wide pending approvals remain restricted');
    expect(html).toContain('104');
    expect(html).toContain('Face &amp; RFID');
    expect(html).not.toContain('modBiometricsTitle');

    const calledUrls = getSpy.mock.calls.map((c) => c[0]);
    expect(calledUrls).not.toContain('/customers/pending');
    expect(calledUrls).not.toContain('/dashboard/metrics');
    expect(calledUrls).not.toContain('/collections/sessions');
    expect(calledUrls).not.toContain('/reports/cash-bank-book');
    expect(html).not.toContain('data-testid="command-tile-billing-payments"');
    qc.clear();
  });

  it('BRANCH_MANAGER and custom roles follow server-issued permissions strictly with API error/loading handling', async () => {
    const branchSess = mockStaffAuthSession(
      'BRANCH_MANAGER',
      ['feed:read', 'feed:manage', 'customers:read', 'customers:approve'],
      'Anil Deshpande'
    );
    const branchGates = resolveRoleHomeQueryGates('CUSTOM', branchSess, true);
    expect(branchGates.feedProductsAllowed).toBe(true);
    expect(branchGates.feedFinancialAllowed).toBe(false);
    expect(branchGates.pendingCustomersAllowed).toBe(false);
    expect(branchGates.directoryCountAllowed).toBe(true);
    expect(branchGates.metricsFetchAllowed).toBe(false);
    expect(branchGates.cashBankAllowed).toBe(false);

    const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/feed/products') {
        return {
          data: {
            count: 4,
            data: [{ id: 'f1', name: 'Cattle Feed', currentStock: 10, minimumStockLevel: 5, baseUnit: 'bag', status: 'ACTIVE' }],
          },
        } as any;
      }
      if (url === '/customers') {
        return { data: { count: 1, data: [], total: 28 } } as any;
      }
      return { data: { success: true } } as any;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = await flushAllActiveQueries(qc, branchSess);

    expect(html).toContain('data-testid="role-home-custom"');
    expect(html).toContain('Permission-Driven Workspace');
    expect(html).toContain('data-testid="command-tile-stock-inventory"');
    expect(html).toContain('data-testid="command-tile-farmers"');
    expect(html).not.toContain('data-testid="command-tile-billing-payments"');
    expect(getSpy.mock.calls.some((c) => c[0] === '/feed/financial-summary')).toBe(false);
    expect(getSpy.mock.calls.some((c) => c[0] === '/customers/pending')).toBe(false);
    expect(getSpy.mock.calls.some((c) => c[0] === '/dashboard/metrics')).toBe(false);
    expect(getSpy.mock.calls.some((c) => c[0] === '/reports/cash-bank-book')).toBe(false);
    qc.clear();

    // API Error on org-wide Accountant displays honest Unavailable + Error Banner without fabricated cash figures
    const errSess = mockStaffAuthSession(
      'ACCOUNTANT',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.ACCOUNTANT!,
      'Vidya Joshi',
      null
    );
    jest.spyOn(apiClient, 'get').mockRejectedValue(new Error('503 Service Unavailable'));
    const errQc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
    const errHtml = await flushAllActiveQueries(errQc, errSess);
    expect(errHtml).toContain('Unavailable');
    expect(errHtml).toContain('data-testid="dashboard-metrics-error-banner"');
    expect(errHtml).not.toContain('₹ 1,77,500');
    errQc.clear();
  });

  it('maintains complete EN, MR, and KN translation dictionaries across all role-home keys', () => {
    const dicts = getTranslationDictionaries();
    const roleKeys = Object.keys(dicts).filter((k) => k.startsWith('roleHome'));
    expect(roleKeys.length).toBeGreaterThanOrEqual(25);

    for (const key of roleKeys) {
      const entry = (dicts as Record<string, { en: string; mr: string; kn: string }>)[key];
      expect(typeof entry.en).toBe('string');
      expect(typeof entry.mr).toBe('string');
      expect(typeof entry.kn).toBe('string');
      expect(entry.en.trim().length).toBeGreaterThan(0);
      expect(entry.mr.trim().length).toBeGreaterThan(0);
      expect(entry.kn.trim().length).toBeGreaterThan(0);
      expect(entry.en.toLowerCase()).not.toContain('sync succeeded');
      expect(entry.en.toLowerCase()).not.toContain('records synced');
    }

    // Spot check Marathi & Kannada UI switch on Registration Desk
    mockStaffAuthSession(
      'REGISTRATION_OFFICER',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.REGISTRATION_OFFICER!,
      'Kavita Mane'
    );
    const qcMr = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const mrSpy = jest.spyOn(LanguageModule, 'useCustomerTranslation').mockImplementation(() => ({
      locale: 'mr',
      setLocale: jest.fn(),
      toggleLocale: jest.fn(),
      t: (key) => (dicts as Record<string, { en: string; mr: string; kn: string }>)[key]?.mr || String(key),
    }));
    const htmlMr = renderToStaticMarkup(
      <QueryClientProvider client={qcMr}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    expect(htmlMr).toContain('शेतकरी नोंदणी कक्ष');
    mrSpy.mockRestore();

    const knSpy = jest.spyOn(LanguageModule, 'useCustomerTranslation').mockImplementation(() => ({
      locale: 'kn',
      setLocale: jest.fn(),
      toggleLocale: jest.fn(),
      t: (key) => (dicts as Record<string, { en: string; mr: string; kn: string }>)[key]?.kn || String(key),
    }));
    const htmlKn = renderToStaticMarkup(
      <QueryClientProvider client={qcMr}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    expect(htmlKn).toContain('ರೈತ ನೋಂದಣಿ ಕೇಂದ್ರ');
    knSpy.mockRestore();
    qcMr.clear();
  });
});
