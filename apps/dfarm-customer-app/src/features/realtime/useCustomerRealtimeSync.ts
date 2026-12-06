import { useEffect, useRef, useCallback } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { apiClient, API_BASE_URL } from '../../services/api-client';
import { secureStorage } from '../../services/secure-storage';
import { useAuth } from '../auth/useAuth';

export type CustomerRealtimeState = 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED' | 'ERROR';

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
 * with AppState foreground refresh and fallback polling when SSE is disconnected.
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

  const invalidateByEventType = useCallback(
    (eventType: string) => {
      if (
        eventType === 'COLLECTION_ACCEPTED' ||
        eventType === 'COLLECTION_SYNCED' ||
        eventType === 'COLLECTION_ADJUSTED' ||
        eventType === 'COLLECTION_REJECTED' ||
        eventType === 'COLLECTION_MANUAL_REVIEW'
      ) {
        queryClient.invalidateQueries({ queryKey: ['collection'] });
        queryClient.invalidateQueries({ queryKey: ['ledger'] });
      } else if (
        eventType === 'LEDGER_UPDATED' ||
        eventType === 'FEED_SALE_RECORDED' ||
        eventType === 'PAYMENT_RECORDED'
      ) {
        queryClient.invalidateQueries({ queryKey: ['ledger'] });
        queryClient.invalidateQueries({ queryKey: ['bills'] });
      } else if (eventType === 'BILL_GENERATED') {
        queryClient.invalidateQueries({ queryKey: ['bills'] });
        queryClient.invalidateQueries({ queryKey: ['ledger'] });
      } else if (eventType === 'CUSTOMER_UPDATED') {
        queryClient.invalidateQueries({ queryKey: ['customers'] });
      } else {
        // RESYNC_REQUIRED or generic foreground refresh
        queryClient.invalidateQueries({ queryKey: ['collection'] });
        queryClient.invalidateQueries({ queryKey: ['ledger'] });
        queryClient.invalidateQueries({ queryKey: ['bills'] });
        queryClient.invalidateQueries({ queryKey: ['customers', 'profile'] });
      }
      recordSync(eventType);
    },
    [queryClient, recordSync]
  );

  const handleParsedEvent = useCallback(
    (eventType: string, rawData: string, rawLastId?: string) => {
      try {
        const parsed = JSON.parse(rawData);
        if (eventType === 'CONNECTED') {
          setConnectionState('CONNECTED');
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

    let retryDelay = 2000;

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
      const delay = Math.min(15000, retryDelay);
      retryDelay = Math.min(15000, Math.round(retryDelay * 1.5));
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
          retryDelay = 2000;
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

        CUSTOMER_EVENT_TYPES.forEach((evtType) => {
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

        xhr.onreadystatechange = () => {
          if (isCancelledRef.current) return;
          if (xhr.readyState === XMLHttpRequest.HEADERS_RECEIVED && xhr.status === 200) {
            setConnectionState('CONNECTED');
            retryDelay = 2000;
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
        connectWebEventSource();
      } else {
        connectNativeStreamingXhr();
      }
    };

    connect();

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if (prev !== 'active' && nextState === 'active') {
        // Immediately refresh authoritative data on returning to foreground
        invalidateByEventType('RESYNC_REQUIRED');
        if (!eventSourceRef.current && !xhrRef.current) {
          retryDelay = 2000;
          connect();
        }
      }
    });

    return () => {
      isCancelledRef.current = true;
      appStateSub.remove();
      cleanupStreams();
      setConnectionState('DISCONNECTED');
    };
  }, [
    session?.token,
    session?.dairyId,
    session?.customerId,
    handleParsedEvent,
    invalidateByEventType,
    setConnectionState,
  ]);

  // Fallback polling when SSE is not connected (ensures fast sync even behind restrictive proxies)
  useEffect(() => {
    if (!session?.token || !session?.dairyId || !session?.customerId) return;
    if (connectionState === 'CONNECTED') return;

    const timer = setInterval(() => {
      if (appStateRef.current === 'active') {
        invalidateByEventType('RESYNC_REQUIRED');
      }
    }, 8000);

    return () => clearInterval(timer);
  }, [session?.token, session?.dairyId, session?.customerId, connectionState, invalidateByEventType]);

  return { connectionState };
}
