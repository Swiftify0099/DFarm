import { useEffect, useRef, useCallback } from 'react';
import { AppState, type AppStateStatus, Platform } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { apiClient, API_BASE_URL } from '../../services/api-client';
import { secureStorage } from '../../services/secure-storage';
import { useAuth } from '../auth/useAuth';
import { canAccessRouteGroup } from '../auth/unified/routeGuard';

export type StaffRealtimeState = 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED' | 'ERROR';

interface StaffRealtimeStore {
  connectionState: StaffRealtimeState;
  lastEventType: string | null;
  lastEventAt: string | null;
  lastShiftEvent: {
    eventType: 'SESSION_OPENED' | 'SESSION_CLOSED';
    sessionCode: string | null;
    autoClosed: boolean;
    autoOpened: boolean;
    occurredAt: string;
  } | null;
  setConnectionState: (state: StaffRealtimeState) => void;
  recordEvent: (eventType: string, payload?: Record<string, any>) => void;
  clearShiftEvent: () => void;
}

export const useStaffRealtimeStore = create<StaffRealtimeStore>((set) => ({
  connectionState: 'DISCONNECTED',
  lastEventType: null,
  lastEventAt: null,
  lastShiftEvent: null,
  setConnectionState: (connectionState) => set({ connectionState }),
  recordEvent: (eventType, payload) => {
    const nowIso = new Date().toISOString();
    const isShiftEvent = eventType === 'SESSION_OPENED' || eventType === 'SESSION_CLOSED';
    set((state) => ({
      lastEventType: eventType,
      lastEventAt: nowIso,
      lastShiftEvent: isShiftEvent
        ? {
            eventType,
            sessionCode: payload?.sessionCode ? String(payload.sessionCode) : null,
            autoClosed: Boolean(payload?.autoClosed),
            autoOpened: Boolean(payload?.autoOpened),
            occurredAt: payload?.occurredAt ? String(payload.occurredAt) : nowIso,
          }
        : state.lastShiftEvent,
    }));
  },
  clearShiftEvent: () => set({ lastShiftEvent: null }),
}));

const STAFF_SSE_EVENT_TYPES = [
  'SESSION_OPENED',
  'SESSION_CLOSED',
  'COLLECTION_ACCEPTED',
  'COLLECTION_ADJUSTED',
  'RATE_CHART_UPDATED',
  'STATION_STATUS_CHANGED',
  'DEVICE_BLOCKED',
] as const;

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
      if (!line || line.startsWith(':')) continue;
      const colonIdx = line.indexOf(':');
      const field = colonIdx >= 0 ? line.slice(0, colonIdx) : line;
      const rawVal = colonIdx >= 0 ? line.slice(colonIdx + 1) : '';
      const val = rawVal.startsWith(' ') ? rawVal.slice(1) : rawVal;

      if (field === 'id') id = val;
      else if (field === 'event') eventName = val;
      else if (field === 'data') dataLines.push(val);
    }

    if (dataLines.length > 0) {
      onFrame({ id, event: eventName, data: dataLines.join('\n') });
    }
  }

  return remainder;
}

/**
 * Staff realtime SSE stream subscriber backed by `/api/v1/dairy-admin/events`.
 * Never closes shift sessions locally; invalidates authoritative React Query caches
 * when backend events arrive, on AppState resume, on network recovery, or via bounded
 * fallback polling while disconnected.
 */
export function useStaffRealtimeSync(options?: {
  enabled?: boolean;
  centerId?: string | null;
}) {
  const enabled = options?.enabled ?? true;
  const centerId = options?.centerId ?? null;
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const isStaff = canAccessRouteGroup(session, '(staff)');

  const setConnectionState = useStaffRealtimeStore((s) => s.setConnectionState);
  const recordEvent = useStaffRealtimeStore((s) => s.recordEvent);
  const connectionState = useStaffRealtimeStore((s) => s.connectionState);

  const eventSourceRef = useRef<EventSource | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastEventIdRef = useRef<string | null>(null);
  const processedEventIdsRef = useRef<Set<string>>(new Set());
  const appStateRef = useRef<AppStateStatus>((AppState.currentState || 'active') as AppStateStatus);
  const isCancelledRef = useRef(false);

  const invalidateByEventType = useCallback(
    (eventType: string, payload?: Record<string, any>) => {
      if (eventType === 'SESSION_OPENED' || eventType === 'SESSION_CLOSED') {
        void queryClient.invalidateQueries({ queryKey: ['staff-mod-active-session'] });
        void queryClient.invalidateQueries({ queryKey: ['role-home', 'active-session'] });
        void queryClient.invalidateQueries({ queryKey: ['staff-dashboard-metrics'] });
      } else if (eventType === 'COLLECTION_ACCEPTED' || eventType === 'COLLECTION_ADJUSTED') {
        void queryClient.invalidateQueries({ queryKey: ['staff-mod-active-session'] });
        void queryClient.invalidateQueries({ queryKey: ['staff-mod-txns'] });
        void queryClient.invalidateQueries({ queryKey: ['role-home', 'active-session'] });
        void queryClient.invalidateQueries({ queryKey: ['staff-dashboard-metrics'] });
      } else if (eventType === 'RATE_CHART_UPDATED' || eventType === 'MEASUREMENT_CONFIG_UPDATED') {
        void queryClient.invalidateQueries({ queryKey: ['staff-mod-rate-charts'] });
        void queryClient.invalidateQueries({ queryKey: ['phase6-intake-active-charts'] });
        void queryClient.invalidateQueries({ queryKey: ['staff-mod-measurement-config'] });
        void queryClient.invalidateQueries({ queryKey: ['phase6-measurement-config'] });
        void queryClient.invalidateQueries({ queryKey: ['phase6-settings-measurement'] });
        void queryClient.invalidateQueries({ queryKey: ['phase6-rate-cells'] });
      } else {
        void queryClient.invalidateQueries({ queryKey: ['staff-mod-active-session'] });
        void queryClient.invalidateQueries({ queryKey: ['staff-mod-txns'] });
        void queryClient.invalidateQueries({ queryKey: ['staff-mod-rate-charts'] });
        void queryClient.invalidateQueries({ queryKey: ['phase6-intake-active-charts'] });
        void queryClient.invalidateQueries({ queryKey: ['phase6-measurement-config'] });
        void queryClient.invalidateQueries({ queryKey: ['role-home', 'active-session'] });
      }
      recordEvent(eventType, payload);
    },
    [queryClient, recordEvent]
  );

  const handleParsedEvent = useCallback(
    (eventType: string, rawData: string, rawLastId?: string) => {
      try {
        const parsed = JSON.parse(rawData);
        if (eventType === 'CONNECTED') {
          setConnectionState('CONNECTED');
          if (parsed?.eventId) lastEventIdRef.current = String(parsed.eventId);
          recordEvent('CONNECTED');
          return;
        }
        if (eventType === 'RESYNC_REQUIRED') {
          invalidateByEventType('RESYNC_REQUIRED');
          return;
        }
        const stableId = rawLastId || parsed?.eventId;
        if (stableId) {
          lastEventIdRef.current = String(stableId);
          if (processedEventIdsRef.current.has(String(stableId))) return;
          processedEventIdsRef.current.add(String(stableId));
          if (processedEventIdsRef.current.size > 500) {
            const oldest = processedEventIdsRef.current.values().next().value;
            if (oldest) processedEventIdsRef.current.delete(oldest);
          }
        }
        invalidateByEventType(eventType, parsed?.payload ?? parsed);
      } catch {
        // Ignore malformed SSE payload
      }
    },
    [invalidateByEventType, recordEvent, setConnectionState]
  );

  useEffect(() => {
    isCancelledRef.current = false;
    const token = session?.token;
    const dairyId = session?.dairyId;

    if (!enabled || !isStaff || !token || !dairyId) {
      setConnectionState('DISCONNECTED');
      return;
    }

    let retryDelay = 3000;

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

    const scheduleReconnect = () => {
      if (isCancelledRef.current) return;
      const delay = Math.min(30_000, retryDelay);
      retryDelay = Math.min(30_000, Math.round(retryDelay * 1.5));
      reconnectTimerRef.current = setTimeout(() => {
        if (!isCancelledRef.current && appStateRef.current === 'active') {
          connect();
        }
      }, delay);
    };

    const connectWebEventSource = async () => {
      try {
        setConnectionState('CONNECTING');
        const ticketRes = await apiClient.post<{
          success: boolean;
          ticket?: string;
          data?: { ticket?: string };
        }>('/dairy-admin/events/ticket');
        const ticket = ticketRes.data?.ticket || ticketRes.data?.data?.ticket;
        if (!ticket || isCancelledRef.current) {
          throw new Error('Missing staff SSE ticket');
        }
        const originBase =
          typeof window !== 'undefined' && window.location?.origin
            ? window.location.origin
            : 'http://localhost';
        const url = new URL(`${API_BASE_URL}/dairy-admin/events`, originBase);
        url.searchParams.set('ticket', ticket);
        url.searchParams.set('organizationId', dairyId);
        if (centerId) url.searchParams.set('centerId', centerId);
        if (lastEventIdRef.current) url.searchParams.set('lastEventId', lastEventIdRef.current);

        const es = new EventSource(url.toString(), { withCredentials: true });
        eventSourceRef.current = es;

        es.onopen = () => {
          if (isCancelledRef.current) {
            es.close();
            return;
          }
          setConnectionState('CONNECTED');
          retryDelay = 3000;
        };
        es.onerror = () => {
          if (isCancelledRef.current) return;
          setConnectionState('ERROR');
          es.close();
          eventSourceRef.current = null;
          scheduleReconnect();
        };
        es.addEventListener('CONNECTED', (e: MessageEvent) => {
          handleParsedEvent('CONNECTED', e.data, (e as any).lastEventId);
        });
        es.addEventListener('RESYNC_REQUIRED', (e: MessageEvent) => {
          handleParsedEvent('RESYNC_REQUIRED', e.data, (e as any).lastEventId);
        });
        STAFF_SSE_EVENT_TYPES.forEach((evtType) => {
          es.addEventListener(evtType, (e: MessageEvent) => {
            handleParsedEvent(evtType, e.data, (e as any).lastEventId);
          });
        });
      } catch {
        if (!isCancelledRef.current) {
          setConnectionState('ERROR');
          scheduleReconnect();
        }
      }
    };

    const connectNativeStreamingXhr = async () => {
      try {
        setConnectionState('CONNECTING');
        const freshToken = (await secureStorage.getAccessToken()) || token;
        const freshDairyId = (await secureStorage.getDairyId()) || dairyId;
        if (!freshToken || !freshDairyId || isCancelledRef.current) return;

        const xhr = new XMLHttpRequest();
        xhrRef.current = xhr;

        const qs = new URLSearchParams({ organizationId: freshDairyId });
        if (centerId) qs.set('centerId', centerId);
        if (lastEventIdRef.current) qs.set('lastEventId', lastEventIdRef.current);

        xhr.open('GET', `${API_BASE_URL}/dairy-admin/events?${qs.toString()}`, true);
        xhr.setRequestHeader('Authorization', `Bearer ${freshToken}`);
        xhr.setRequestHeader('Accept', 'text/event-stream');
        xhr.setRequestHeader('Cache-Control', 'no-cache');
        xhr.setRequestHeader('X-Dairy-Tenant-Id', freshDairyId);
        if (lastEventIdRef.current) {
          xhr.setRequestHeader('Last-Event-ID', lastEventIdRef.current);
        }

        let processedLength = 0;
        let pendingBuffer = '';

        xhr.onreadystatechange = () => {
          if (isCancelledRef.current) return;
          if (xhr.readyState === XMLHttpRequest.HEADERS_RECEIVED && xhr.status === 200) {
            setConnectionState('CONNECTED');
            retryDelay = 3000;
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
          scheduleReconnect();
        };
        xhr.onloadend = () => {
          if (isCancelledRef.current) return;
          setConnectionState('DISCONNECTED');
          xhrRef.current = null;
          scheduleReconnect();
        };
        xhr.send();
      } catch {
        if (!isCancelledRef.current) {
          setConnectionState('ERROR');
          scheduleReconnect();
        }
      }
    };

    const connect = () => {
      cleanupStreams();
      if (isCancelledRef.current) return;
      if (Platform.OS === 'web' && typeof EventSource !== 'undefined') {
        void connectWebEventSource();
      } else {
        void connectNativeStreamingXhr();
      }
    };

    connect();

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if (prev !== 'active' && nextState === 'active') {
        invalidateByEventType('RESYNC_REQUIRED');
        if (!eventSourceRef.current && !xhrRef.current) {
          retryDelay = 3000;
          connect();
        }
      }
    });

    const handleWebOnline = () => {
      invalidateByEventType('RESYNC_REQUIRED');
      if (!eventSourceRef.current && !xhrRef.current) {
        retryDelay = 3000;
        connect();
      }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', handleWebOnline);
    }

    return () => {
      isCancelledRef.current = true;
      appStateSub.remove();
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('online', handleWebOnline);
      }
      cleanupStreams();
      setConnectionState('DISCONNECTED');
    };
  }, [enabled, isStaff, session?.token, session?.dairyId, centerId, handleParsedEvent, invalidateByEventType, setConnectionState]);

  // Bounded fallback poll when SSE stream is disconnected (never closes shift sessions locally)
  useEffect(() => {
    if (!enabled || !isStaff || !session?.token || !session?.dairyId) return;
    if (connectionState === 'CONNECTED') return;
    const timer = setInterval(() => {
      if (appStateRef.current === 'active') {
        void queryClient.invalidateQueries({ queryKey: ['staff-mod-active-session'] });
        void queryClient.invalidateQueries({ queryKey: ['role-home', 'active-session'] });
      }
    }, 30_000);
    return () => clearInterval(timer);
  }, [enabled, isStaff, session?.token, session?.dairyId, connectionState, queryClient]);

  return { connectionState };
}
