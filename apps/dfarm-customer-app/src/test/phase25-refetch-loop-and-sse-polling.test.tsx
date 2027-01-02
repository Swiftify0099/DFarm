/**
 * Phase 25A — Customer App Deterministic Tests
 * Covers:
 * - P24-CUST-001: MilkCollectionModuleView focus / AppState / reconnect / shift-boundary refetch loop prevention
 * - P24-CUST-002: useCustomerRealtimeSync adaptive SSE fallback coordinator, single-flight resync, 429 Retry-After, multi-mount dedupe
 */

const mockAppStateListeners = new Set<(state: string) => void>();
const mockWindowListeners = new Map<string, Set<() => void>>();
let mockCurrentAppState = 'active';
let mockFocusCallbacks: Array<() => void | (() => void)> = [];

// Lightweight deterministic React hook driver for Jest node environment (no jsdom/RNTL installed).
interface HookSlot {
  kind: string;
  value: any;
  deps?: any[];
  cleanup?: (() => void) | void;
}
let hookSlots: HookSlot[] = [];
let hookCursor = 0;
let pendingEffects: Array<() => void> = [];
let pendingFocusEffects: Array<{ fn: () => void | (() => void); slot: HookSlot }> = [];

function depsChanged(prev: any[] | undefined, next: any[] | undefined): boolean {
  if (!prev || !next) return true;
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

function resetHookDriver() {
  for (const s of hookSlots) {
    if (typeof s.cleanup === 'function') s.cleanup();
  }
  hookSlots = [];
  hookCursor = 0;
  pendingEffects = [];
  pendingFocusEffects = [];
  mockFocusCallbacks = [];
}

function flushDriverEffects() {
  const effs = pendingEffects.splice(0, pendingEffects.length);
  for (const run of effs) run();
  const focusEffs = pendingFocusEffects.splice(0, pendingFocusEffects.length);
  for (const entry of focusEffs) {
    if (typeof entry.slot.cleanup === 'function') entry.slot.cleanup();
    entry.slot.cleanup = entry.fn();
  }
}

const mockQueryClient = {
  invalidateQueries: jest.fn(async () => {}),
  refetchQueries: jest.fn(async () => {}),
};

const mockUseQuery = jest.fn();
const mockApiPost = jest.fn();
const mockApiGet = jest.fn();
const mockSessionRef: { current: any } = {
  current: {
    token: 'tok-cust-1',
    dairyId: 'dairy-1',
    centerId: 'center-1',
    customerId: 'cust-1',
    userId: 'user-1',
    role: 'DAIRY_OWNER',
    permissions: ['collections:read', 'collections:create', 'rate_charts:read', 'customers:read'],
  },
};

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (initial: any) => {
      const idx = hookCursor++;
      if (!hookSlots[idx]) {
        hookSlots[idx] = { kind: 'state', value: typeof initial === 'function' ? initial() : initial };
      }
      const slot = hookSlots[idx];
      const setState = (next: any) => {
        slot.value = typeof next === 'function' ? next(slot.value) : next;
      };
      return [slot.value, setState];
    },
    useRef: (initial: any) => {
      const idx = hookCursor++;
      if (!hookSlots[idx]) {
        hookSlots[idx] = { kind: 'ref', value: { current: initial } };
      }
      return hookSlots[idx].value;
    },
    useMemo: (factory: () => any, deps: any[]) => {
      const idx = hookCursor++;
      const slot = hookSlots[idx];
      if (!slot || depsChanged(slot.deps, deps)) {
        hookSlots[idx] = { kind: 'memo', value: factory(), deps };
      }
      return hookSlots[idx].value;
    },
    useCallback: (fn: any, deps: any[]) => {
      const idx = hookCursor++;
      const slot = hookSlots[idx];
      if (!slot || depsChanged(slot.deps, deps)) {
        hookSlots[idx] = { kind: 'callback', value: fn, deps };
      }
      return hookSlots[idx].value;
    },
    useSyncExternalStore: (_subscribe: any, getSnapshot: () => any) => getSnapshot(),
    useDebugValue: () => {},
    useEffect: (fn: () => void | (() => void), deps?: any[]) => {
      const idx = hookCursor++;
      const prev = hookSlots[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        const slot: HookSlot = prev || { kind: 'effect', value: null };
        slot.deps = deps;
        hookSlots[idx] = slot;
        pendingEffects.push(() => {
          if (typeof slot.cleanup === 'function') slot.cleanup();
          slot.cleanup = fn();
        });
      }
    },
  };
});

jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
  Pressable: 'Pressable',
  Text: 'Text',
  View: 'View',
  StyleSheet: { create: (x: any) => x },
  AppState: {
    get currentState() {
      return mockCurrentAppState;
    },
    addEventListener: (_evt: string, listener: (state: string) => void) => {
      mockAppStateListeners.add(listener);
      return {
        remove: () => mockAppStateListeners.delete(listener),
      };
    },
  },
}));

jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const idx = hookCursor++;
    const prev = hookSlots[idx];
    if (!prev || prev.value !== effect) {
      const slot: HookSlot = prev || { kind: 'focus', value: effect };
      slot.value = effect;
      hookSlots[idx] = slot;
      mockFocusCallbacks.push(effect);
      pendingFocusEffects.push({ fn: effect, slot });
    }
  },
}));

jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => mockQueryClient,
  useQuery: (opts: any) => mockUseQuery(opts),
  useMutation: () => ({ mutate: jest.fn(), mutateAsync: jest.fn(), isPending: false }),
}));

jest.mock('../services/api-client', () => ({
  API_BASE_URL: 'https://api.example.test/api/v1',
  apiClient: {
    post: (...args: any[]) => mockApiPost(...args),
    get: (...args: any[]) => mockApiGet(...args),
  },
  isRequestCanceledError: () => false,
}));

jest.mock('../services/secure-storage', () => ({
  secureStorage: {
    getAccessToken: jest.fn(async () => 'tok-cust-1'),
    getDairyId: jest.fn(async () => 'dairy-1'),
  },
}));

jest.mock('../features/auth/useAuth', () => ({
  useAuth: () => ({ session: mockSessionRef.current }),
}));

let mockIsOffline = false;
jest.mock('../components/BusinessOperationFeedback', () => ({
  OfflineSensitiveNoticeBanner: () => null,
  OperationFeedbackBanner: () => null,
  useBusinessOnlineStatus: () => ({ isOffline: mockIsOffline }),
}));

jest.mock('../features/i18n/useCustomerLanguage', () => ({
  useCustomerTranslation: () => ({
    locale: 'en-IN',
    t: (k: string) => k,
  }),
}));

jest.mock('../features/realtime/useStaffRealtimeSync', () => ({
  useStaffRealtimeSync: () => {},
  useStaffRealtimeStore: (sel: any) => sel({ lastShiftEvent: null, clearShiftEvent: jest.fn() }),
}));

jest.mock('../hardware/collectionHardwareService', () => ({
  ESP32_NORDIC_UART_PROFILE: {
    serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
    txCharacteristicUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
    rxCharacteristicUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
  },
  evaluateEkomilkMilkCollectionSuitability: () => ({ suitable: false }),
  sharedCollectionHardwareOrchestrator: {
    getDiagnosticsSnapshot: () => ({
      latestReading: null,
      devices: [],
      esp32: { connectionState: 'DISCONNECTED', discoveredDevices: [] },
      scale: { connectionState: 'DISCONNECTED' },
      analyzer: { connectionState: 'DISCONNECTED' },
      printer: { connectionState: 'DISCONNECTED' },
      rfid: { connectionState: 'DISCONNECTED' },
    }),
    getFreshAnalyzerFrame: () => null,
    getFreshScaleFrame: () => null,
    getFreshWeightFrame: () => null,
    subscribe: () => () => {},
    syncTenantContext: () => {},
    clearAttemptReadings: () => {},
  },
}));

jest.mock('../services/dairy-business.service', () => ({
  dairyBusinessService: {
    listRegisteredKioskDevices: jest.fn(async () => []),
    getDairyMeasurementConfig: jest.fn(async () => ({})),
    listRateChartsWithMeta: jest.fn(async () => ({ charts: [] })),
  },
}));

jest.mock('../design-system', () => ({
  ClayBadge: 'ClayBadge',
  ClayButton: 'ClayButton',
  ClayCard: 'ClayCard',
  ClayInput: 'ClayInput',
}));

jest.mock('../components/modules/moduleStyles', () => ({
  moduleSharedStyles: {},
}));

import {
  useCustomerRealtimeSync,
  useRealtimeStatusStore,
  CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS,
  CUSTOMER_SSE_FALLBACK_MAX_INTERVAL_MS,
  __getCustomerRealtimeCoordinatorCountForTest,
  __resetCustomerRealtimeCoordinatorsForTest,
} from '../features/realtime/useCustomerRealtimeSync';
import { MilkCollectionModuleView } from '../components/modules/MilkCollectionModuleView';

// Mock EventSource on globalThis for web SSE lifecycle testing
class MockEventSource {
  static instances: MockEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  listeners = new Map<string, Array<(e: any) => void>>();
  closed = false;
  url: string;

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }
  addEventListener(name: string, fn: (e: any) => void) {
    const arr = this.listeners.get(name) || [];
    arr.push(fn);
    this.listeners.set(name, arr);
  }
  emit(name: string, data: any, lastEventId?: string) {
    for (const fn of this.listeners.get(name) || []) {
      fn({ data: typeof data === 'string' ? data : JSON.stringify(data), lastEventId });
    }
  }
  close() {
    this.closed = true;
  }
}

async function flushMicrotasks(rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
}

function setOnline(online: boolean) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: online },
    configurable: true,
  });
  const evtName = online ? 'online' : 'offline';
  for (const fn of mockWindowListeners.get(evtName) || []) fn();
}

function setAppState(nextState: string) {
  mockCurrentAppState = nextState;
  for (const fn of mockAppStateListeners) fn(nextState);
}

describe('Phase 25A — P24-CUST-002 useCustomerRealtimeSync Adaptive Fallback', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2027-01-02T06:00:00.000Z'));
    resetHookDriver();
    __resetCustomerRealtimeCoordinatorsForTest();
    mockAppStateListeners.clear();
    mockWindowListeners.clear();
    mockCurrentAppState = 'active';
    MockEventSource.instances = [];
    mockQueryClient.invalidateQueries.mockClear();
    mockQueryClient.refetchQueries.mockClear();
    mockApiPost.mockReset();
    useRealtimeStatusStore.setState({
      connectionState: 'DISCONNECTED',
      lastEventType: null,
      lastSyncedAt: null,
    });
    mockSessionRef.current = {
      token: 'tok-cust-1',
      dairyId: 'dairy-1',
      customerId: 'cust-1',
    };
    (globalThis as any).EventSource = MockEventSource;
    (globalThis as any).window = {
      location: { origin: 'https://app.example.test' },
      addEventListener: (evt: string, fn: () => void) => {
        if (!mockWindowListeners.has(evt)) mockWindowListeners.set(evt, new Set());
        mockWindowListeners.get(evt)!.add(fn);
      },
      removeEventListener: (evt: string, fn: () => void) => {
        mockWindowListeners.get(evt)?.delete(fn);
      },
    };
    setOnline(true);
  });

  afterEach(() => {
    resetHookDriver();
    __resetCustomerRealtimeCoordinatorsForTest();
    jest.useRealTimers();
    delete (globalThis as any).EventSource;
    delete (globalThis as any).window;
  });

  function renderRealtimeHook() {
    hookCursor = 0;
    useCustomerRealtimeSync();
    flushDriverEffects();
  }

  it('eliminates 8-second polling storm when SSE is disconnected and backs off adaptively', async () => {
    mockApiPost.mockRejectedValue(new Error('SSE ticket down'));
    renderRealtimeHook();
    await flushMicrotasks(10);

    // At 8s (old storm interval) and 29s: ZERO polling refetch storms!
    jest.advanceTimersByTime(8_000);
    await flushMicrotasks(6);
    expect(mockQueryClient.refetchQueries).not.toHaveBeenCalled();

    jest.advanceTimersByTime(21_000); // total 29s
    await flushMicrotasks(6);
    expect(mockQueryClient.refetchQueries).not.toHaveBeenCalled();

    // First fallback timer fires at 30s (NOT starved by repeated SSE ticket failures!)
    jest.advanceTimersByTime(1_000); // total 30s
    await flushMicrotasks(10);
    expect(mockQueryClient.refetchQueries).toHaveBeenCalledTimes(4);
    expect(mockQueryClient.invalidateQueries).toHaveBeenCalledWith(
      expect.objectContaining({ refetchType: 'none' })
    );
    expect(mockQueryClient.refetchQueries).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'active' }),
      expect.objectContaining({ cancelRefetch: false })
    );

    // Next poll at 60s fails -> increments failureCount so subsequent poll backs off to >=60s!
    mockQueryClient.refetchQueries.mockClear();
    mockQueryClient.refetchQueries.mockRejectedValue(new Error('network blip'));
    jest.advanceTimersByTime(CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS); // total 60s
    await flushMicrotasks(10);
    expect(mockQueryClient.refetchQueries).toHaveBeenCalledTimes(4);

    // At +30s (total 90s): MUST NOT fire (proving adaptive backoff > 30s kicked in!)
    mockQueryClient.refetchQueries.mockClear();
    mockQueryClient.refetchQueries.mockResolvedValue(undefined);
    jest.advanceTimersByTime(CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS); // total 90s
    await flushMicrotasks(6);
    expect(mockQueryClient.refetchQueries).not.toHaveBeenCalled();

    // At <=300s cap: eventually fires and succeeds (eventual consistency preserved!)
    jest.advanceTimersByTime(CUSTOMER_SSE_FALLBACK_MAX_INTERVAL_MS);
    await flushMicrotasks(10);
    expect(mockQueryClient.refetchQueries).toHaveBeenCalledTimes(4);
    expect(CUSTOMER_SSE_FALLBACK_MAX_INTERVAL_MS).toBe(300_000);
  });

  it('stops fallback polling immediately when SSE connects and preserves event invalidation map', async () => {
    mockApiPost.mockResolvedValue({ data: { success: true, ticket: 'ticket-ok' } });
    renderRealtimeHook();
    await flushMicrotasks(10);

    const es = MockEventSource.instances[0];
    expect(es).toBeTruthy();
    es.onopen?.();
    await flushMicrotasks(6);

    // Advance 2 minutes while connected -> ZERO fallback polling calls!
    jest.advanceTimersByTime(120_000);
    await flushMicrotasks(6);
    expect(mockQueryClient.refetchQueries).not.toHaveBeenCalled();

    // Real SSE event still invalidates mapped active query prefixes cleanly
    es.emit('BILL_GENERATED', { eventId: 'evt-bill-1' }, 'evt-bill-1');
    expect(mockQueryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['bills'],
      refetchType: 'active',
    });
    expect(mockQueryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['ledger'],
      refetchType: 'active',
    });
  });

  it('respects HTTP 429 Retry-After header and pauses polling in background and offline', async () => {
    mockApiPost.mockRejectedValue({
      response: { status: 429, headers: { 'retry-after': '90' } },
    });
    renderRealtimeHook();
    await flushMicrotasks(10);

    // At 30s and 89s -> must NOT poll (honoring Retry-After: 90)!
    jest.advanceTimersByTime(89_000);
    await flushMicrotasks(6);
    expect(mockQueryClient.refetchQueries).not.toHaveBeenCalled();

    // At 90s -> resumes safely
    jest.advanceTimersByTime(1_000);
    await flushMicrotasks(10);
    expect(mockQueryClient.refetchQueries).toHaveBeenCalledTimes(4);

    // Pause on background and offline
    mockQueryClient.refetchQueries.mockClear();
    setAppState('background');
    jest.advanceTimersByTime(120_000);
    await flushMicrotasks(6);
    expect(mockQueryClient.refetchQueries).not.toHaveBeenCalled();

    setOnline(false);
    setAppState('active');
    jest.advanceTimersByTime(120_000);
    await flushMicrotasks(6);
    expect(mockQueryClient.refetchQueries).not.toHaveBeenCalled();

    // Online reconnect triggers ONE coordinated resync
    setOnline(true);
    await flushMicrotasks(10);
    expect(mockQueryClient.refetchQueries).toHaveBeenCalledTimes(4);
  });

  it('shares a single coordinator across multiple mounts and deduplicates concurrent RESYNC_REQUIRED events', async () => {
    mockApiPost.mockResolvedValue({ data: { success: true, ticket: 'ticket-2' } });
    // Mount 1
    const slotsA = hookSlots;
    renderRealtimeHook();
    await flushMicrotasks(6);
    const savedA = hookSlots;

    // Mount 2 (separate component instance, same authenticated session)
    hookSlots = [];
    hookCursor = 0;
    pendingEffects = [];
    pendingFocusEffects = [];
    useCustomerRealtimeSync();
    flushDriverEffects();
    await flushMicrotasks(6);
    const savedB = hookSlots;

    expect(__getCustomerRealtimeCoordinatorCountForTest()).toBe(1);

    // Emit 3 concurrent RESYNC_REQUIRED events -> single-flight + cooldown => ONLY 1 resync cycle (4 prefix calls)!
    const es = MockEventSource.instances[MockEventSource.instances.length - 1];
    es.emit('RESYNC_REQUIRED', { reason: 'gap1' });
    es.emit('RESYNC_REQUIRED', { reason: 'gap2' });
    es.emit('RESYNC_REQUIRED', { reason: 'gap3' });
    await flushMicrotasks(10);
    expect(mockQueryClient.refetchQueries).toHaveBeenCalledTimes(4);

    // Cleanup both mounts cleanly
    for (const s of [...savedA, ...savedB, ...slotsA]) {
      if (typeof s.cleanup === 'function') s.cleanup();
    }
    hookSlots = [];
    expect(__getCustomerRealtimeCoordinatorCountForTest()).toBe(0);
  });
});

describe('Phase 25A — P24-CUST-001 MilkCollectionModuleView Refetch Loop Fix', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2027-01-02T06:00:00.000Z'));
    resetHookDriver();
    mockAppStateListeners.clear();
    mockCurrentAppState = 'active';
    mockIsOffline = false;
    mockUseQuery.mockReset();
  });

  afterEach(() => {
    resetHookDriver();
    jest.useRealTimers();
  });

  it('does NOT enter an infinite refetch loop when useQuery result objects change identity on every render', async () => {
    const activeSessionRefetch = jest.fn(async () => ({}));
    const transactionsRefetch = jest.fn(async () => ({}));
    const configRefetch = jest.fn(async () => ({}));
    const chartsRefetch = jest.fn(async () => ({}));

    const baseNow = Date.now();
    let configUpdatedAt = baseNow; // fresh (< 30s)
    let chartsUpdatedAt = baseNow; // fresh (< 30s)

    const gates: any = {
      moduleAllowed: true,
      canQueryActiveSession: true,
      canQueryRecentTransactions: true,
      canQueryRateCharts: true,
      dataScope: {
        mode: 'SINGLE_CENTER',
        organizationId: 'dairy-1',
        isOrganizationWide: false,
        verifiedCenterId: 'center-1',
        allowedCenterIds: ['center-1'],
        scopeKey: 'dairy-1|center-1',
        isValid: true,
      },
    };

    const renderView = (isFetchingFlag: boolean, nextWindowStartIso?: string) => {
      mockUseQuery.mockImplementation((opts: any) => {
        const key = String(opts?.queryKey?.[0] || '');
        if (key === 'phase6-measurement-config') {
          return { data: { centerId: 'center-1' }, isLoading: false, isError: false, isFetching: isFetchingFlag, dataUpdatedAt: configUpdatedAt, refetch: configRefetch };
        }
        if (key === 'phase6-intake-active-charts') {
          return { data: [], isLoading: false, isError: false, isFetching: isFetchingFlag, dataUpdatedAt: chartsUpdatedAt, refetch: chartsRefetch };
        }
        return { data: [], isLoading: false, isError: false, isFetching: isFetchingFlag, dataUpdatedAt: baseNow, refetch: jest.fn() };
      });

      hookCursor = 0;
      (MilkCollectionModuleView as any)({
        session: mockSessionRef.current,
        gates,
        isWide: false,
        scopeSubtitle: 'Center 1',
        // BRAND-NEW object references on every single render (the exact Phase 24 trigger!)
        activeSessionQuery: {
          data: { isCollectionOpen: true, centerId: 'center-1', nextWindowStartIso },
          isLoading: isFetchingFlag,
          isError: false,
          refetch: activeSessionRefetch,
        },
        transactionsQuery: {
          data: [],
          isLoading: isFetchingFlag,
          isError: false,
          refetch: transactionsRefetch,
        },
        navigateGuarded: jest.fn(),
        LoadingView: null,
        ErrorView: () => null,
      });
      flushDriverEffects();
    };

    // Mount + simulate 10 query state flip renders (loading -> success -> refetching -> success)
    renderView(true);
    for (let i = 0; i < 10; i++) {
      renderView(i % 2 === 0);
      await flushMicrotasks(4);
    }

    // Focus callback identity MUST remain stable -> ZERO loop refetches!
    expect(mockFocusCallbacks.length).toBe(1);
    expect(activeSessionRefetch).toHaveBeenCalledTimes(0);
    expect(transactionsRefetch).toHaveBeenCalledTimes(0);
    expect(configRefetch).toHaveBeenCalledTimes(0);
    expect(chartsRefetch).toHaveBeenCalledTimes(0);

    // Explicit focus revisit (after mount focus was consumed) triggers 1 bounded refresh;
    // fresh static config (<30s) is NOT force-refetched!
    mockFocusCallbacks[0]!();
    await flushMicrotasks(4);
    expect(activeSessionRefetch).toHaveBeenCalledTimes(1);
    expect(transactionsRefetch).toHaveBeenCalledTimes(1);
    expect(configRefetch).toHaveBeenCalledTimes(0);
    expect(chartsRefetch).toHaveBeenCalledTimes(0);

    // Immediate foreground resume + offline->online reconnect inside 2s window are deduplicated!
    setAppState('background');
    setAppState('active');
    mockIsOffline = true;
    renderView(false);
    mockIsOffline = false;
    renderView(false);
    await flushMicrotasks(4);
    expect(activeSessionRefetch).toHaveBeenCalledTimes(1);

    // Advance 35s -> config/charts become stale; next focus refreshes them cleanly once
    jest.advanceTimersByTime(35_000);
    mockFocusCallbacks[0]!();
    await flushMicrotasks(4);
    expect(activeSessionRefetch).toHaveBeenCalledTimes(2);
    expect(configRefetch).toHaveBeenCalledTimes(1);
    expect(chartsRefetch).toHaveBeenCalledTimes(1);

    // Scheduled shift window boundary fires activeSession refetch exactly once
    const futureIso = new Date(Date.now() + 5_000).toISOString();
    renderView(false, futureIso);
    jest.advanceTimersByTime(7_500);
    await flushMicrotasks(4);
    expect(activeSessionRefetch).toHaveBeenCalledTimes(3);
  });
});
