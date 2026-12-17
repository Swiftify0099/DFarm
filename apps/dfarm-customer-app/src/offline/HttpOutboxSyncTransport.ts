import { apiClient } from '../services/api-client';
import type {
  OutboxEventRecord,
  OutboxServerAckItem,
  OutboxSyncTransport,
  OutboxSyncTransportResponse,
} from './types';

function parseRetryAfterHeader(headers: Record<string, any> | undefined): number | null {
  if (!headers) return null;
  const raw = headers['retry-after'] ?? headers['Retry-After'];
  if (!raw) return null;
  const asNum = Number(raw);
  if (Number.isFinite(asNum) && asNum > 0) {
    return Math.ceil(asNum);
  }
  const parsedDate = Date.parse(String(raw));
  if (Number.isFinite(parsedDate)) {
    const diffSec = Math.ceil((parsedDate - Date.now()) / 1000);
    return diffSec > 0 ? diffSec : null;
  }
  return null;
}

/**
 * HTTP transport adapter calling `POST /api/v1/sync/outbox/batch` via `apiClient`.
 * Classifies Axios / ApiClient errors cleanly without leaking tokens or fabricating acks.
 */
export class HttpOutboxSyncTransport implements OutboxSyncTransport {
  constructor(private readonly requestTimeoutMs = 15000) {}

  async sendBatch(
    events: OutboxEventRecord[],
    signal?: AbortSignal
  ): Promise<OutboxSyncTransportResponse> {
    if (events.length === 0) {
      return { httpStatus: 200, results: [] };
    }

    const first = events[0];
    const body = {
      events: events.map((ev) => ({
        eventId: ev.id,
        idempotencyKey: ev.idempotencyKey,
        aggregateType: ev.aggregateType,
        aggregateId: ev.aggregateId,
        operationType: ev.operationType,
        sequenceNumber: ev.sequenceNumber,
        payload: JSON.parse(ev.payloadJson) as Record<string, unknown>,
        expectedServerVersion: ev.expectedServerVersion,
        actorType: ev.actorType,
        actorId: ev.actorId,
        organizationId: ev.organizationId,
        dairyId: ev.dairyId ?? ev.organizationId,
        centerId: ev.centerId,
        deviceId: ev.deviceId,
      })),
    };

    try {
      const res = await apiClient.post('/sync/outbox/batch', body, {
        timeout: this.requestTimeoutMs,
        signal,
        headers: {
          'X-Dairy-Id': first.dairyId || first.organizationId,
          'X-Dairy-Tenant-Id': first.organizationId,
          ...(first.centerId ? { 'X-Center-Id': first.centerId } : {}),
        },
      });

      const payload = res.data as Record<string, any>;
      const results = (payload?.data?.results || payload?.results || []) as OutboxServerAckItem[];
      return {
        httpStatus: res.status || 200,
        results,
      };
    } catch (err: any) {
      const status =
        Number(err?.response?.status ?? err?.statusCode ?? 0) || 0;
      const retryAfterSeconds = parseRetryAfterHeader(err?.response?.headers);
      const data = err?.response?.data as Record<string, any> | undefined;
      const errorCode =
        data?.error?.code ?? err?.code ?? (status ? `HTTP_${status}` : 'NETWORK_ERROR');
      const errorMessage =
        data?.error?.message ?? err?.message ?? 'Synchronization network request failed';
      const results = (data?.data?.results || data?.results) as
        | OutboxServerAckItem[]
        | undefined;

      // Classify timeout & network unavailability distinctly when HTTP status is absent
      if (status === 0) {
        const msgUpper = String(err?.message || '').toUpperCase();
        const codeUpper = String(err?.code || '').toUpperCase();
        const isTimeout =
          codeUpper === 'ECONNABORTED' ||
          codeUpper === 'ETIMEDOUT' ||
          err?.name === 'AbortError' ||
          msgUpper.includes('TIMEOUT') ||
          msgUpper.includes('ABORTED');
        return {
          httpStatus: isTimeout ? 408 : 0,
          errorCode: isTimeout ? 'REQUEST_TIMEOUT' : 'NETWORK_UNAVAILABLE',
          errorMessage,
        };
      }

      return {
        httpStatus: status,
        retryAfterSeconds,
        results,
        errorCode: String(errorCode),
        errorMessage: String(errorMessage),
      };
    }
  }
}
