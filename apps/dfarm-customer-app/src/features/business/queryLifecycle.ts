import type { QueryClient } from '@tanstack/react-query';
import { isRetryableWarmupError } from '../../services/api-client';
import { useStaffConnectivityStore } from '../realtime/useStaffConnectivity';

export interface SessionIdentitySnapshot {
  token?: string | null;
  actorType?: string | null;
  customerId?: string | null;
  dairyId?: string | null;
  centerId?: string | null;
  role?: string | null;
}

/**
 * Produces a stable identity & tenant signature used to detect actor, role,
 * dairy, or center transitions so memory-only business queries are wiped cleanly.
 */
export function buildSessionIdentitySignature(
  session: SessionIdentitySnapshot | null | undefined
): string {
  if (!session || !session.token) {
    return 'ANON';
  }
  return [
    String(session.actorType || '').toUpperCase(),
    String(session.customerId || ''),
    String(session.dairyId || ''),
    String(session.centerId || ''),
    String(session.role || '').toUpperCase(),
  ].join('|');
}

/**
 * Clears all sensitive online-first operational query caches from memory-only React Query storage.
 * Preserves only core auth session metadata (unless `includeAuth` is true on full logout).
 */
export function clearSensitiveBusinessQueries(
  queryClient: QueryClient,
  options?: { includeAuth?: boolean }
): void {
  if (options?.includeAuth) {
    queryClient.clear();
    return;
  }
  queryClient.removeQueries({
    predicate: (query) => {
      const rootKey = Array.isArray(query.queryKey) ? String(query.queryKey[0] ?? '') : '';
      return rootKey !== 'auth';
    },
  });
}

/**
 * Safe retry policy exclusively for idempotent read queries.
 * Financial and business mutations must never use blind automatic retries.
 */
export function shouldRetrySafeOnlineQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) {
    return false;
  }
  if (
    error instanceof OfflineSensitiveBusinessError ||
    (error as { code?: string })?.code === 'OFFLINE_SENSITIVE_BUSINESS_UNAVAILABLE'
  ) {
    return false;
  }
  if (isDeviceCurrentlyOffline()) {
    return false;
  }
  const status = (error as { statusCode?: number; response?: { status?: number } })?.statusCode ??
    (error as { response?: { status?: number } })?.response?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return false;
  }
  return isRetryableWarmupError(error);
}

/**
 * Checks real connectivity state without fabricating offline queues for Phase 6 business data.
 */
export function isDeviceCurrentlyOffline(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  return useStaffConnectivityStore?.getState?.()?.status === 'OFFLINE';
}

export class OfflineSensitiveBusinessError extends Error {
  readonly code = 'OFFLINE_SENSITIVE_BUSINESS_UNAVAILABLE';
  readonly isOffline = true;

  constructor(
    message = 'You are offline. Sensitive dairy operations require a live server connection and cannot be stored unapproved offline.'
  ) {
    super(message);
    this.name = 'OfflineSensitiveBusinessError';
  }
}

/**
 * Fail-closed guard executed before every Phase 6 sensitive operational request.
 * Prevents routing PII, milk collection, or financial entries into unapproved offline storage.
 */
export function assertOnlineForSensitiveBusinessAction(customMessage?: string): void {
  if (isDeviceCurrentlyOffline()) {
    throw new OfflineSensitiveBusinessError(customMessage);
  }
}

/**
 * Generates a unique cryptographic idempotency key for a single user-initiated financial
 * or inventory submission. Reuse only when retrying the identical user confirmation action.
 */
export function createOperationIdempotencyKey(prefix: string): string {
  const cleanPrefix = prefix
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24) || 'OP';

  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } })
    .crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(12);
    cryptoObj.getRandomValues(bytes);
    let hex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i]!.toString(16).padStart(2, '0');
    }
    return `${cleanPrefix}-${Date.now().toString(36)}-${hex}`;
  }

  return `${cleanPrefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
