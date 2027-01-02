import { useEffect, useRef, useCallback } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { apiClient, API_BASE_URL } from '../../services/api-client';
import { secureStorage } from '../../services/secure-storage';
import { useAuth } from '../auth/useAuth';

export type CustomerRealtimeState = 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED' | 'ERROR';

export const CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS = 30_000;
export const CUSTOMER_SSE_FALLBACK_MAX_INTERVAL_MS = 300_000;
export const CUSTOMER_SSE_RESYNC_COOLDOWN_MS = 5_000;
const MAX_RETRY_AFTER_MS = 3_600_000;
const SSE_BASE_RECONNECT_DELAY_MS = 2_000;
const SSE_MAX_RECONNECT_DELAY_MS = 30_000;

interface RealtimeStatusStore {
  connectionState: CustomerRealtimeState;
  lastEventType: string | null;
  lastSyncedAt: string | null;
  setConnectionState: (state: CustomerRealtimeState) => void;
  recordSync: (eventType?: string) => void;
}

export const useRealtimeStatusStore = create<RealtimeStatusStore>((set) => ({
  connectionState: 'DISCONNECTED',
  lastEventType: null,
  lastSyncedAt: null,
  setConnectionState: (connectionState) => set({ connectionState }),
  recordSync: (eventType) =>
    set({
      lastEventType: eventType || null,
      lastSyncedAt: new Date().toISOString(),
    }),
}));

const CUSTOMER_EVENT_TYPES = [
  'COLLECTION_ACCEPTED',
  'COLLECTION_SYNCED',
  'COLLECTION_ADJUSTED',
  'COLLECTION_REJECTED',
  'COLLECTION_MANUAL_REVIEW',
  'LEDGER_UPDATED',
  'FEED_SALE_RECORDED',
  'PAYMENT_RECORDED',
  'BILL_GENERATED',
  'CUSTOMER_UPDATED',
] as const;

const RESYNC_QUERY_PREFIXES: ReadonlyArray<ReadonlyArray<string>> = [
  ['collection'],
  ['ledger'],
  ['bills'],
  ['customers', 'profile'],
];

export function parseRetryAfterHeaderMs(rawHeader: unknown): number | null {
  if (rawHeader === undefined || rawHeader === null || rawHeader === '') return null;
  if (typeof rawHeader === 'number' && Number.isFinite(rawHeader) && rawHeader > 0) {
    return Math.min(Math.round(rawHeader * 1_000), MAX_RETRY_AFTER_MS);
  }
  const raw = String(rawHeader).trim();
  if (/^\d+(\.\d+)?$/.test(raw)) {
    const secs = Number(raw);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(Math.round(secs * 1_000), MAX_RETRY_AFTER_MS);
    }
  }
  const parsedDate = Date.parse(raw);
  if (Number.isFinite(parsedDate)) {
    const deltaMs = parsedDate - Date.now();
    if (deltaMs > 0) {
      return Math.min(deltaMs, MAX_RETRY_AFTER_MS);
    }
  }
  return null;
}

function extractRetryAfterFromError(err: any): { isRateLimited: boolean; retryAfterMs: number | null } {
  const status = Number(err?.response?.status ?? err?.status ?? err?.statusCode ?? 0);
  const headers = err?.response?.headers;
  let headerVal: unknown = null;
  if (headers) {
    if (typeof headers.get === 'function') {
      headerVal = headers.get('retry-after') ?? headers.get('Retry-After');
    } else {
      headerVal = headers['retry-after'] ?? headers['Retry-After'];
    }
  }
  return {
    isRateLimited: status === 429,
    retryAfterMs: status === 429 ? parseRetryAfterHeaderMs(headerVal) : null,
  };
}

function isDeviceOnline(): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

function isAppActive(state: AppStateStatus): boolean {
  return state === 'active';
}

interface SessionFallbackCoordinator {
  sessionKey: string;
  refCount: number;
  timer: ReturnType<typeof setTimeout> | null;
  inFlightResync: Promise<void> | null;
  failureCount: number;
  nextAllowedAtMs: number;
  lastResyncAtMs: number;
  isConnected: boolean;
  appState: AppStateStatus;
  queryClient: QueryClient;
  recordSync: (eventType?: string) => void;
}

const sessionFallbackCoordinators = new Map<string, SessionFallbackCoordinator>();

function computeFallbackDelayMs(failureCount: number): number {
  const exp = Math.min(Math.max(0, failureCount), 4);
  return Math.min(
    CUSTOMER_SSE_FALLBACK_MAX_INTERVAL_MS,
    CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS * Math.pow(2, exp)
  );
}

function stopCoordinatorTimer(coord: SessionFallbackCoordinator): void {
  if (coord.timer) {
    clearTimeout(coord.timer);
    coord.timer = null;
  }
}

function getOrCreateCoordinator(
  sessionKey: string,
  queryClient: QueryClient,
  recordSync: (eventType?: string) => void
): SessionFallbackCoordinator {
  const existing = sessionFallbackCoordinators.get(sessionKey);
  if (existing) {
    existing.refCount += 1;
    existing.queryClient = queryClient;
    existing.recordSync = recordSync;
    return existing;
  }
  const created: SessionFallbackCoordinator = {
    sessionKey,
    refCount: 1,
    timer: null,
    inFlightResync: null,
    failureCount: 0,
    nextAllowedAtMs: 0,
    lastResyncAtMs: 0,
    isConnected: false,
    appState: (AppState.currentState || 'active') as AppStateStatus,
    queryClient,
    recordSync,
  };
  sessionFallbackCoordinators.set(sessionKey, created);
  return created;
}

function releaseCoordinator(sessionKey: string): void {
  const coord = sessionFallbackCoordinators.get(sessionKey);
  if (!coord) return;
  coord.refCount -= 1;
  if (coord.refCount <= 0) {
    stopCoordinatorTimer(coord);
    sessionFallbackCoordinators.delete(sessionKey);
  }
}

function scheduleCoordinatorPoll(coord: SessionFallbackCoordinator, explicitDelayMs?: number): void {
  stopCoordinatorTimer(coord);
  if (
    coord.refCount <= 0 ||
    coord.isConnected ||
    !isAppActive(coord.appState) ||
    !isDeviceOnline()
  ) {
    return;
  }

  const baseDelay =
    explicitDelayMs !== undefined
      ? Math.max(CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS, explicitDelayMs)
      : computeFallbackDelayMs(coord.failureCount);
  const now = Date.now();
  const rateLimitWait = coord.nextAllowedAtMs > now ? coord.nextAllowedAtMs - now : 0;
  const delayMs = Math.max(baseDelay, rateLimitWait);

  coord.timer = setTimeout(() => {
    coord.timer = null;
    if (
      coord.refCount <= 0 ||
      coord.isConnected ||
      !isAppActive(coord.appState) ||
      !isDeviceOnline()
    ) {
      return;
    }
    void runCoordinatedResync(coord, 'poll');
  }, delayMs);
}

function applyRateLimitBackoff(coord: SessionFallbackCoordinator, retryAfterMs: number | null): void {
  const delay = Math.max(
    CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS,
    retryAfterMs ?? computeFallbackDelayMs(coord.failureCount + 1)
  );
  coord.failureCount = Math.min(coord.failureCount + 1, 6);
  coord.nextAllowedAtMs = Math.max(coord.nextAllowedAtMs, Date.now() + delay);
  scheduleCoordinatorPoll(coord, delay);
}

function runCoordinatedResync(
  coord: SessionFallbackCoordinator,
  reason: 'poll' | 'foreground' | 'reconnect' | 'sse_resync'
): Promise<void> {
  if (coord.refCount <= 0 || !isAppActive(coord.appState) || !isDeviceOnline()) {
    return Promise.resolve();
  }

  if (coord.inFlightResync) {
    return coord.inFlightResync;
  }

  const now = Date.now();
  if (coord.nextAllowedAtMs > now) {
    if (!coord.isConnected) {
      scheduleCoordinatorPoll(coord, coord.nextAllowedAtMs - now);
    }
    return Promise.resolve();
  }

  const minSpacing =
    reason === 'sse_resync' || reason === 'foreground' || reason === 'reconnect'
      ? CUSTOMER_SSE_RESYNC_COOLDOWN_MS
      : CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS;
  if (coord.lastResyncAtMs > 0 && now - coord.lastResyncAtMs < minSpacing) {
    if (!coord.isConnected && reason === 'poll') {
      scheduleCoordinatorPoll(coord, minSpacing - (now - coord.lastResyncAtMs));
    }
    return Promise.resolve();
  }

  coord.lastResyncAtMs = now;
  let flight!: Promise<void>;
  flight = (async () => {
    let encounteredError = false;
    let rateLimitedRetryAfterMs: number | null = null;

    try {
      // Mark all relevant prefixes stale without triggering background refetches for inactive modules.
      // Only currently active/mounted queries are refetched immediately, preserving eventual consistency.
      const refetchTasks: Array<Promise<unknown>> = [];
      for (const prefix of RESYNC_QUERY_PREFIXES) {
        await coord.queryClient.invalidateQueries({
          queryKey: prefix,
          refetchType: 'none',
        });
        refetchTasks.push(
          coord.queryClient.refetchQueries(
            { queryKey: prefix, type: 'active' },
            { throwOnError: true, cancelRefetch: false }
          )
        );
      }

      const settled = await Promise.allSettled(refetchTasks);
      for (const item of settled) {
        if (item.status === 'rejected') {
          encounteredError = true;
          const { isRateLimited, retryAfterMs } = extractRetryAfterFromError(item.reason);
          if (isRateLimited) {
            const candidate = retryAfterMs ?? CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS;
            rateLimitedRetryAfterMs =
              rateLimitedRetryAfterMs === null
                ? candidate
                : Math.max(rateLimitedRetryAfterMs, candidate);
          }
        }
      }

      coord.recordSync('RESYNC_REQUIRED');
    } catch (err) {
      encounteredError = true;
      const { isRateLimited, retryAfterMs } = extractRetryAfterFromError(err);
      if (isRateLimited) {
        rateLimitedRetryAfterMs = retryAfterMs ?? CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS;
      }
    } finally {
      if (coord.inFlightResync === flight) {
        coord.inFlightResync = null;
      }
    }

    if (rateLimitedRetryAfterMs !== null) {
      applyRateLimitBackoff(coord, rateLimitedRetryAfterMs);
      return;
    }

    if (encounteredError) {
      coord.failureCount = Math.min(coord.failureCount + 1, 6);
    } else {
      coord.failureCount = 0;
    }

    if (!coord.isConnected && isAppActive(coord.appState) && isDeviceOnline()) {
      scheduleCoordinatorPoll(coord);
    }
  })();

  coord.inFlightResync = flight;
  return flight;
}

/**
 * Test helper for inspecting or resetting active fallback coordinators in unit tests.
 */
export function __getCustomerRealtimeCoordinatorCountForTest(): number {
  return sessionFallbackCoordinators.size;
}

export function __resetCustomerRealtimeCoordinatorsForTest(): void {
  for (const coord of sessionFallbackCoordinators.values()) {
    stopCoordinatorTimer(coord);
  }
  sessionFallbackCoordinators.clear();
}

/**
 * Parses raw SSE text chunks into complete SSE frames and returns unconsumed trailing buffer.
 */
function parseSseChunks(
  buffer: string,
  onFrame: (frame: { id?: string; event: string; data: string }) => void
): string {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const remainder = blocks.pop() ?? '';

  for (const block of blocks) {
    if (!block.trim()) continue;
    let id: string | undefined;
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue; // skip keep-alive comments
      const colonIdx = line.indexOf(':');
      const field = colonIdx >= 0 ? line.slice(0, colonIdx) : line;
      const rawVal = colonIdx >= 0 ? line.slice(colonIdx + 1) : '';
      const val = rawVal.startsWith(' ') ? rawVal.slice(1) : rawVal;

      if (field === 'id') {
        id = val;
      } else if (field === 'event') {
        eventName = val;
      } else if (field === 'data') {
        dataLines.push(val);
      }
    }

    if (dataLines.length > 0) {
      onFrame({ id, event: eventName, data: dataLines.join('\n') });
    }
  }

  return remainder;
}

/**
 * Maintains a persistent, tenant- and customer-isolated realtime SSE connection
 * across Web (EventSource + SSE ticket) and React Native Android/iOS (streaming XHR),
 * with a single per-session adaptive fallback coordinator when SSE is disconnected.
 */
export function useCustomerRealtimeSync() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const setConnectionState = useRealtimeStatusStore((s) => s.setConnectionState);
  const recordSync = useRealtimeStatusStore((s) => s.recordSync);
  const connectionState = useRealtimeStatusStore((s) => s.connectionState);

  const eventSourceRef = useRef<EventSource | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastEventIdRef = useRef<string | null>(null);
  const processedEventIdsRef = useRef<Set<string>>(new Set());
  const appStateRef = useRef<AppStateStatus>((AppState.currentState || 'active') as AppStateStatus);
  const isCancelledRef = useRef(false);
  const coordinatorRef = useRef<SessionFallbackCoordinator | null>(null);

  const invalidateByEventType = useCallback(
    (eventType: string) => {
      if (
        eventType === 'COLLECTION_ACCEPTED' ||
        eventType === 'COLLECTION_SYNCED' ||
        eventType === 'COLLECTION_ADJUSTED' ||
        eventType === 'COLLECTION_REJECTED' ||
        eventType === 'COLLECTION_MANUAL_REVIEW'
      ) {
        queryClient.invalidateQueries({ queryKey: ['collection'], refetchType: 'active' });
        queryClient.invalidateQueries({ queryKey: ['ledger'], refetchType: 'active' });
        recordSync(eventType);
      } else if (
        eventType === 'LEDGER_UPDATED' ||
        eventType === 'FEED_SALE_RECORDED' ||
        eventType === 'PAYMENT_RECORDED'
      ) {
        queryClient.invalidateQueries({ queryKey: ['ledger'], refetchType: 'active' });
        queryClient.invalidateQueries({ queryKey: ['bills'], refetchType: 'active' });
        recordSync(eventType);
      } else if (eventType === 'BILL_GENERATED') {
        queryClient.invalidateQueries({ queryKey: ['bills'], refetchType: 'active' });
        queryClient.invalidateQueries({ queryKey: ['ledger'], refetchType: 'active' });
        recordSync(eventType);
      } else if (eventType === 'CUSTOMER_UPDATED') {
        queryClient.invalidateQueries({ queryKey: ['customers'], refetchType: 'active' });
        recordSync(eventType);
      } else {
        // RESYNC_REQUIRED or generic foreground refresh: funnel through single-flight coordinator
        const coord = coordinatorRef.current;
        if (coord) {
          void runCoordinatedResync(coord, 'sse_resync');
        } else {
          for (const prefix of RESYNC_QUERY_PREFIXES) {
            queryClient.invalidateQueries({ queryKey: prefix, refetchType: 'active' });
          }
          recordSync(eventType);
        }
      }
    },
    [queryClient, recordSync]
  );

  const handleParsedEvent = useCallback(
    (eventType: string, rawData: string, rawLastId?: string) => {
      try {
        const parsed = JSON.parse(rawData);
        if (eventType === 'CONNECTED') {
          setConnectionState('CONNECTED');
          if (coordinatorRef.current) {
            coordinatorRef.current.isConnected = true;
            coordinatorRef.current.failureCount = 0;
            stopCoordinatorTimer(coordinatorRef.current);
          }
          if (parsed?.eventId) {
            lastEventIdRef.current = String(parsed.eventId);
          }
          recordSync('CONNECTED');
          return;
        }
        if (eventType === 'RESYNC_REQUIRED') {
          invalidateByEventType('RESYNC_REQUIRED');
          return;
        }

        const stableId = rawLastId || parsed?.eventId;
        if (stableId) {
          lastEventIdRef.current = String(stableId);
          if (processedEventIdsRef.current.has(String(stableId))) {
            return;
          }
          processedEventIdsRef.current.add(String(stableId));
          if (processedEventIdsRef.current.size > 500) {
            const oldest = processedEventIdsRef.current.values().next().value;
            if (oldest) processedEventIdsRef.current.delete(oldest);
          }
        }

        invalidateByEventType(eventType);
      } catch {
        // Ignore malformed JSON frames
      }
    },
    [invalidateByEventType, recordSync, setConnectionState]
  );

  useEffect(() => {
    isCancelledRef.current = false;
    const token = session?.token;
    const dairyId = session?.dairyId;
    const customerId = session?.customerId;

    if (!token || !dairyId || !customerId) {
      setConnectionState('DISCONNECTED');
      return;
    }

    const sessionKey = `${dairyId}|${customerId}`;
    const coordinator = getOrCreateCoordinator(sessionKey, queryClient, recordSync);
    coordinatorRef.current = coordinator;
    coordinator.appState = (AppState.currentState || 'active') as AppStateStatus;
    appStateRef.current = coordinator.appState;

    let retryDelay = SSE_BASE_RECONNECT_DELAY_MS;

    const cleanupStreams = () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (eventSourceRef.current) {
        try {
          eventSourceRef.current.close();
        } catch {}
        eventSourceRef.current = null;
      }
      if (xhrRef.current) {
        try {
          xhrRef.current.abort();
        } catch {}
        xhrRef.current = null;
      }
    };

    const scheduleReconnect = (explicitDelayMs?: number) => {
      if (isCancelledRef.current || !isAppActive(appStateRef.current) || !isDeviceOnline()) {
        return;
      }
      const nextDelay =
        explicitDelayMs !== undefined
          ? Math.max(SSE_BASE_RECONNECT_DELAY_MS, explicitDelayMs)
          : Math.min(SSE_MAX_RECONNECT_DELAY_MS, retryDelay);
      if (explicitDelayMs === undefined) {
        retryDelay = Math.min(SSE_MAX_RECONNECT_DELAY_MS, Math.round(retryDelay * 1.5));
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        if (!isCancelledRef.current && isAppActive(appStateRef.current) && isDeviceOnline()) {
          connect();
        }
      }, nextDelay);
    };

    const markDisconnectedAndPoll = (rateLimitRetryAfterMs?: number | null) => {
      coordinator.isConnected = false;
      if (rateLimitRetryAfterMs !== undefined && rateLimitRetryAfterMs !== null) {
        applyRateLimitBackoff(coordinator, rateLimitRetryAfterMs);
      } else if (!coordinator.timer && !coordinator.inFlightResync) {
        // Do not reset/starve an already-scheduled fallback poll timer during repeated SSE reconnect failures.
        scheduleCoordinatorPoll(coordinator);
      }
    };

    const connectWebEventSource = async () => {
      if (!isDeviceOnline() || !isAppActive(appStateRef.current)) return;
      try {
        setConnectionState('CONNECTING');
        const ticketRes = await apiClient.post<{
          success: boolean;
          ticket?: string;
          data?: { ticket?: string };
        }>('/customers/events/ticket');

        const ticket = ticketRes.data?.ticket || ticketRes.data?.data?.ticket;
        if (!ticket) {
          throw new Error('Missing SSE ticket');
        }
        if (isCancelledRef.current) return;

        const originBase =
          typeof window !== 'undefined' && window.location?.origin
            ? window.location.origin
            : 'http://localhost';
        const url = new URL(`${API_BASE_URL}/customers/events`, originBase);
        url.searchParams.set('ticket', ticket);
        url.searchParams.set('organizationId', dairyId);
        if (lastEventIdRef.current) {
          url.searchParams.set('lastEventId', lastEventIdRef.current);
        }

        const es = new EventSource(url.toString(), { withCredentials: true });
        eventSourceRef.current = es;

        es.onopen = () => {
          if (isCancelledRef.current) {
            es.close();
            return;
          }
          setConnectionState('CONNECTED');
          coordinator.isConnected = true;
          coordinator.failureCount = 0;
          stopCoordinatorTimer(coordinator);
          retryDelay = SSE_BASE_RECONNECT_DELAY_MS;
        };

        es.onerror = () => {
          if (isCancelledRef.current) return;
          setConnectionState('ERROR');
          es.close();
          eventSourceRef.current = null;
          markDisconnectedAndPoll();
          scheduleReconnect();
        };

        es.addEventListener('CONNECTED', (e: MessageEvent) => {
          handleParsedEvent('CONNECTED', e.data, (e as any).lastEventId);
        });
        es.addEventListener('RESYNC_REQUIRED', (e: MessageEvent) => {
          handleParsedEvent('RESYNC_REQUIRED', e.data, (e as any).lastEventId);
        });

        CUSTOMER_EVENT_TYPES.forEach((evtType) => {
          es.addEventListener(evtType, (e: MessageEvent) => {
            handleParsedEvent(evtType, e.data, (e as any).lastEventId);
          });
        });
      } catch (err) {
        if (!isCancelledRef.current) {
          setConnectionState('ERROR');
          const { isRateLimited, retryAfterMs } = extractRetryAfterFromError(err);
          if (isRateLimited) {
            const delay = retryAfterMs ?? CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS;
            markDisconnectedAndPoll(delay);
            scheduleReconnect(delay);
          } else {
            coordinator.failureCount = Math.min(coordinator.failureCount + 1, 6);
            markDisconnectedAndPoll();
            scheduleReconnect();
          }
        }
      }
    };

    const connectNativeStreamingXhr = async () => {
      if (!isDeviceOnline() || !isAppActive(appStateRef.current)) return;
      try {
        setConnectionState('CONNECTING');
        const freshToken = (await secureStorage.getAccessToken()) || token;
        const freshDairyId = (await secureStorage.getDairyId()) || dairyId;
        if (!freshToken || !freshDairyId || isCancelledRef.current) return;

        const xhr = new XMLHttpRequest();
        xhrRef.current = xhr;

        const qs = new URLSearchParams({ organizationId: freshDairyId });
        if (lastEventIdRef.current) {
          qs.set('lastEventId', lastEventIdRef.current);
        }
        xhr.open('GET', `${API_BASE_URL}/customers/events?${qs.toString()}`, true);
        xhr.setRequestHeader('Authorization', `Bearer ${freshToken}`);
        xhr.setRequestHeader('Accept', 'text/event-stream');
        xhr.setRequestHeader('Cache-Control', 'no-cache');
        xhr.setRequestHeader('X-Dairy-Tenant-Id', freshDairyId);
        if (lastEventIdRef.current) {
          xhr.setRequestHeader('Last-Event-ID', lastEventIdRef.current);
        }

        let processedLength = 0;
        let pendingBuffer = '';
        let rateLimitDelayMs: number | null = null;

        xhr.onreadystatechange = () => {
          if (isCancelledRef.current) return;
          if (xhr.readyState === XMLHttpRequest.HEADERS_RECEIVED) {
            if (xhr.status === 200) {
              setConnectionState('CONNECTED');
              coordinator.isConnected = true;
              coordinator.failureCount = 0;
              stopCoordinatorTimer(coordinator);
              retryDelay = SSE_BASE_RECONNECT_DELAY_MS;
            } else if (xhr.status === 429) {
              const headerVal =
                typeof xhr.getResponseHeader === 'function'
                  ? xhr.getResponseHeader('Retry-After')
                  : null;
              rateLimitDelayMs =
                parseRetryAfterHeaderMs(headerVal) ?? CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS;
            }
          }
        };

        xhr.onprogress = () => {
          if (isCancelledRef.current) return;
          const text = xhr.responseText || '';
          if (text.length <= processedLength) return;
          const delta = text.slice(processedLength);
          processedLength = text.length;
          pendingBuffer += delta;
          pendingBuffer = parseSseChunks(pendingBuffer, (frame) => {
            handleParsedEvent(frame.event, frame.data, frame.id);
          });
        };

        xhr.onerror = () => {
          if (isCancelledRef.current) return;
          setConnectionState('ERROR');
          xhrRef.current = null;
          markDisconnectedAndPoll(rateLimitDelayMs);
          scheduleReconnect(rateLimitDelayMs ?? undefined);
        };

        xhr.onloadend = () => {
          if (isCancelledRef.current) return;
          setConnectionState('DISCONNECTED');
          xhrRef.current = null;
          markDisconnectedAndPoll(rateLimitDelayMs);
          scheduleReconnect(rateLimitDelayMs ?? undefined);
        };

        xhr.send();
      } catch {
        if (!isCancelledRef.current) {
          setConnectionState('ERROR');
          coordinator.failureCount = Math.min(coordinator.failureCount + 1, 6);
          markDisconnectedAndPoll();
          scheduleReconnect();
        }
      }
    };

    const connect = () => {
      cleanupStreams();
      if (isCancelledRef.current || !isAppActive(appStateRef.current) || !isDeviceOnline()) return;
      if (Platform.OS === 'web' && typeof EventSource !== 'undefined') {
        connectWebEventSource();
      } else {
        connectNativeStreamingXhr();
      }
    };

    if (isAppActive(appStateRef.current) && isDeviceOnline()) {
      connect();
      scheduleCoordinatorPoll(coordinator);
    }

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      coordinator.appState = nextState;

      if (!isAppActive(nextState)) {
        stopCoordinatorTimer(coordinator);
        if (reconnectTimerRef.current) {
          clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        return;
      }

      if (!isAppActive(prev) && isAppActive(nextState)) {
        if (isDeviceOnline()) {
          void runCoordinatedResync(coordinator, 'foreground');
          if (!eventSourceRef.current && !xhrRef.current) {
            retryDelay = SSE_BASE_RECONNECT_DELAY_MS;
            connect();
          }
          if (!coordinator.isConnected) {
            scheduleCoordinatorPoll(coordinator);
          }
        }
      }
    });

    const handleBrowserOnline = () => {
      if (isCancelledRef.current || !isAppActive(appStateRef.current)) return;
      void runCoordinatedResync(coordinator, 'reconnect');
      if (!eventSourceRef.current && !xhrRef.current) {
        retryDelay = SSE_BASE_RECONNECT_DELAY_MS;
        connect();
      }
      if (!coordinator.isConnected) {
        scheduleCoordinatorPoll(coordinator);
      }
    };

    const handleBrowserOffline = () => {
      stopCoordinatorTimer(coordinator);
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const canListenBrowserNetwork =
      typeof window !== 'undefined' &&
      typeof window.addEventListener === 'function' &&
      typeof window.removeEventListener === 'function';
    if (canListenBrowserNetwork) {
      window.addEventListener('online', handleBrowserOnline);
      window.addEventListener('offline', handleBrowserOffline);
    }

    return () => {
      isCancelledRef.current = true;
      appStateSub.remove();
      if (canListenBrowserNetwork) {
        window.removeEventListener('online', handleBrowserOnline);
        window.removeEventListener('offline', handleBrowserOffline);
      }
      cleanupStreams();
      const isLastSubscriber = coordinator.refCount <= 1;
      if (isLastSubscriber) {
        coordinator.isConnected = false;
        setConnectionState('DISCONNECTED');
      }
      coordinatorRef.current = null;
      releaseCoordinator(sessionKey);
    };
  }, [
    session?.token,
    session?.dairyId,
    session?.customerId,
    queryClient,
    handleParsedEvent,
    recordSync,
    setConnectionState,
  ]);

  return { connectionState };
}
