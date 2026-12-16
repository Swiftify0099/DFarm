import { useEffect, useCallback, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useIsFetching } from '@tanstack/react-query';
import { create } from 'zustand';
import { apiClient } from '../../services/api-client';

export type StaffConnectivityState = 'ONLINE' | 'CHECKING' | 'OFFLINE';

interface StaffConnectivityStore {
  status: StaffConnectivityState;
  lastCheckedAt: string | null;
  latencyMs: number | null;
  setStatus: (patch: Partial<StaffConnectivityStore>) => void;
}

export const useStaffConnectivityStore = create<StaffConnectivityStore>((set) => ({
  status: 'CHECKING',
  lastCheckedAt: null,
  latencyMs: null,
  setStatus: (patch) => set((state) => ({ ...state, ...patch })),
}));

/**
 * Queries real backend liveness (`GET /health/live`) without fabricating any local offline sync state.
 */
export function useStaffConnectivity(enabled = true) {
  const status = useStaffConnectivityStore((s) => s.status);
  const lastCheckedAt = useStaffConnectivityStore((s) => s.lastCheckedAt);
  const latencyMs = useStaffConnectivityStore((s) => s.latencyMs);
  const setStatus = useStaffConnectivityStore((s) => s.setStatus);
  const activeQueryCount = useIsFetching();
  const inFlightRef = useRef(false);

  const checkConnection = useCallback(async () => {
    if (!enabled || inFlightRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus({
        status: 'OFFLINE',
        lastCheckedAt: new Date().toISOString(),
        latencyMs: null,
      });
      return;
    }

    inFlightRef.current = true;
    setStatus({ status: 'CHECKING' });
    const started = Date.now();
    try {
      await apiClient.get('/health/live', { timeout: 8000 });
      setStatus({
        status: 'ONLINE',
        lastCheckedAt: new Date().toISOString(),
        latencyMs: Math.max(1, Date.now() - started),
      });
    } catch {
      setStatus({
        status: 'OFFLINE',
        lastCheckedAt: new Date().toISOString(),
        latencyMs: null,
      });
    } finally {
      inFlightRef.current = false;
    }
  }, [enabled, setStatus]);

  useEffect(() => {
    if (!enabled) return;
    checkConnection();

    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        checkConnection();
      }
    });

    const handleWebOnline = () => {
      checkConnection();
    };
    const handleWebOffline = () => {
      setStatus({
        status: 'OFFLINE',
        lastCheckedAt: new Date().toISOString(),
        latencyMs: null,
      });
    };

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', handleWebOnline);
      window.addEventListener('offline', handleWebOffline);
    }

    return () => {
      sub.remove();
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('online', handleWebOnline);
        window.removeEventListener('offline', handleWebOffline);
      }
    };
  }, [enabled, checkConnection, setStatus]);

  return {
    status,
    lastCheckedAt,
    latencyMs,
    isSyncingQueries: activeQueryCount > 0,
    checkConnection,
  };
}
