import crypto from 'node:crypto';
import type { Response } from 'express';
import { logger } from '../../shared/logger/index.js';

const MAX_RING_EVENTS = 200;
const HEARTBEAT_INTERVAL_MS = 20000;
const MAX_TIMEOUT_MS = 2_147_483_647;
const SENSITIVE_KEY_PATTERN = /password|secret|token|hash|otp|credential|connectionstring|bankaccount|rawtoken/i;

export type SuperAdminEventType =
  | 'SUPPORT_SESSION_CREATED'
  | 'SUPPORT_SESSION_REVOKED'
  | 'SUPPORT_SESSION_EXPIRED'
  | 'ALERT_CREATED'
  | 'ALERT_ACKNOWLEDGED'
  | 'ALERT_RESOLVED'
  | 'DAIRY_CREATED'
  | 'DAIRY_ACTIVATED'
  | 'DAIRY_SUSPENDED'
  | 'DAIRY_REACTIVATED'
  | 'DAIRY_UPDATED'
  | 'DAIRY_DEPROVISIONED'
  | 'RESYNC_REQUIRED';

export interface SuperAdminRealtimeEvent {
  eventId: string;
  eventType: SuperAdminEventType;
  schemaVersion: number;
  entityId: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}

interface SuperAdminSseClient {
  id: string;
  userId: string;
  role: string;
  res: Response;
  connectedAt: Date;
}

/**
 * Lightweight control-plane SSE event publisher for Super Admin console.
 * Replaces continuous shell polling for support sessions, platform alerts,
 * and dairy onboarding/lifecycle status updates.
 */
export class SuperAdminRealtimePublisher {
  private static instance: SuperAdminRealtimePublisher;

  private readonly clients = new Map<string, SuperAdminSseClient>();
  private readonly ringEvents: SuperAdminRealtimeEvent[] = [];
  private readonly ringEventIds = new Set<string>();
  private readonly expiryTimers = new Map<string, NodeJS.Timeout>();
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private isDestroyed = false;

  private constructor() {
    this.heartbeatInterval = setInterval(() => {
      if (this.isDestroyed) return;
      this.sendKeepAlivePing();
    }, HEARTBEAT_INTERVAL_MS);
    if (this.heartbeatInterval.unref) {
      this.heartbeatInterval.unref();
    }
  }

  public static getInstance(): SuperAdminRealtimePublisher {
    if (!SuperAdminRealtimePublisher.instance) {
      SuperAdminRealtimePublisher.instance = new SuperAdminRealtimePublisher();
    }
    return SuperAdminRealtimePublisher.instance;
  }

  private sanitizePayload(payload: Record<string, unknown>): Record<string, unknown> {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(payload || {})) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        continue;
      }
      if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
        clean[key] = this.sanitizePayload(value as Record<string, unknown>);
      } else {
        clean[key] = value;
      }
    }
    return clean;
  }

  private appendToRingBuffer(event: SuperAdminRealtimeEvent): void {
    if (this.ringEventIds.has(event.eventId)) {
      return;
    }
    this.ringEvents.push(event);
    this.ringEventIds.add(event.eventId);
    while (this.ringEvents.length > MAX_RING_EVENTS) {
      const oldest = this.ringEvents.shift();
      if (oldest) {
        this.ringEventIds.delete(oldest.eventId);
      }
    }
  }

  private sendSseFrame(res: Response, eventName: string, data: Record<string, unknown>, eventId?: string): void {
    if (res.writableEnded || res.destroyed) {
      return;
    }
    const id = eventId || (typeof data.eventId === 'string' ? data.eventId : crypto.randomUUID());
    res.write(`id: ${id}\n`);
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  }

  private sendKeepAlivePing(): void {
    for (const [clientId, client] of this.clients.entries()) {
      if (client.res.writableEnded || client.res.destroyed) {
        this.clients.delete(clientId);
        continue;
      }
      try {
        client.res.write(`: heartbeat ${new Date().toISOString()}\n\n`);
      } catch {
        this.clients.delete(clientId);
      }
    }
  }

  public getConnectedClientCount(): number {
    return this.clients.size;
  }

  public registerClient(params: {
    userId: string;
    role: string;
    res: Response;
    lastEventId?: string;
  }): { clientId: string; unregister: () => void } {
    const clientId = crypto.randomUUID();
    const client: SuperAdminSseClient = {
      id: clientId,
      userId: params.userId,
      role: params.role,
      res: params.res,
      connectedAt: new Date(),
    };

    this.clients.set(clientId, client);
    logger.info(
      { clientId, userId: params.userId, role: params.role, totalClients: this.clients.size },
      '[SSE] Super Admin realtime subscriber connected'
    );

    const latestEvent = this.ringEvents[this.ringEvents.length - 1];
    const handshakeEventId = latestEvent?.eventId || 'EVT-SA-INIT-EMPTY';

    this.sendSseFrame(
      params.res,
      'CONNECTED',
      {
        eventId: handshakeEventId,
        type: 'CONNECTED',
        serverTime: new Date().toISOString(),
        clientId,
      },
      handshakeEventId
    );

    if (params.lastEventId && !this.isDestroyed) {
      this.replayMissedEvents(client, params.lastEventId);
    }

    let unregistered = false;
    const unregister = () => {
      if (unregistered) return;
      unregistered = true;
      this.clients.delete(clientId);
      logger.info({ clientId, remaining: this.clients.size }, '[SSE] Super Admin subscriber disconnected');
    };

    return { clientId, unregister };
  }

  private replayMissedEvents(client: SuperAdminSseClient, lastEventId: string): void {
    if (lastEventId === 'EVT-SA-INIT-EMPTY') {
      for (const evt of this.ringEvents) {
        try {
          this.sendSseFrame(client.res, evt.eventType, evt as unknown as Record<string, unknown>, evt.eventId);
        } catch {
          this.clients.delete(client.id);
          return;
        }
      }
      return;
    }

    const idx = this.ringEvents.findIndex((e) => e.eventId === lastEventId);
    if (idx < 0) {
      this.sendSseFrame(client.res, 'RESYNC_REQUIRED', {
        eventId: `EVT-SA-RESYNC-${Date.now()}`,
        eventType: 'RESYNC_REQUIRED',
        schemaVersion: 1,
        entityId: client.id,
        occurredAt: new Date().toISOString(),
        payload: {
          reason: 'CURSOR_UNAVAILABLE',
          message: 'Super Admin SSE cursor unavailable; snapshot resync requested.',
        },
      });
      return;
    }

    for (const evt of this.ringEvents.slice(idx + 1)) {
      try {
        this.sendSseFrame(client.res, evt.eventType, evt as unknown as Record<string, unknown>, evt.eventId);
      } catch {
        this.clients.delete(client.id);
        return;
      }
    }
  }

  public broadcast(eventData: {
    eventId?: string;
    eventType: Exclude<SuperAdminEventType, 'RESYNC_REQUIRED'>;
    entityId: string;
    payload?: Record<string, unknown>;
    occurredAt?: string;
  }): SuperAdminRealtimeEvent | null {
    if (this.isDestroyed) {
      return null;
    }

    const event: SuperAdminRealtimeEvent = {
      eventId: eventData.eventId || `EVT-SA-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      eventType: eventData.eventType,
      schemaVersion: 1,
      entityId: eventData.entityId,
      occurredAt: eventData.occurredAt || new Date().toISOString(),
      payload: this.sanitizePayload(eventData.payload || {}),
    };

    this.appendToRingBuffer(event);

    for (const [clientId, client] of this.clients.entries()) {
      if (client.res.writableEnded || client.res.destroyed) {
        this.clients.delete(clientId);
        continue;
      }
      try {
        this.sendSseFrame(client.res, event.eventType, event as unknown as Record<string, unknown>, event.eventId);
      } catch (err) {
        logger.warn({ clientId, err }, '[SSE] Error writing Super Admin frame to client, removing');
        this.clients.delete(clientId);
      }
    }

    return event;
  }

  public scheduleSupportSessionExpiry(sessionId: string, expiresAtIso: string, dairyId?: string): void {
    this.clearSupportSessionExpiry(sessionId);
    if (this.isDestroyed) return;

    const expiresAtMs = new Date(expiresAtIso).getTime();
    if (!Number.isFinite(expiresAtMs)) return;

    const delayMs = Math.min(MAX_TIMEOUT_MS, Math.max(250, expiresAtMs - Date.now() + 250));
    const timer = setTimeout(() => {
      this.expiryTimers.delete(sessionId);
      if (this.isDestroyed) return;
      this.broadcast({
        eventType: 'SUPPORT_SESSION_EXPIRED',
        entityId: sessionId,
        payload: {
          sessionId,
          ...(dairyId ? { dairyId } : {}),
          status: 'expired',
          expiresAt: expiresAtIso,
        },
      });
    }, delayMs);

    if (timer.unref) {
      timer.unref();
    }
    this.expiryTimers.set(sessionId, timer);
  }

  public clearSupportSessionExpiry(sessionId: string): void {
    const existing = this.expiryTimers.get(sessionId);
    if (existing) {
      clearTimeout(existing);
      this.expiryTimers.delete(sessionId);
    }
  }

  public disconnectAllClients(): void {
    for (const [, client] of this.clients.entries()) {
      try {
        client.res.destroy();
      } catch {}
    }
    this.clients.clear();
  }

  public destroy(): void {
    if (this.isDestroyed) return;
    this.isDestroyed = true;

    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }

    for (const timer of this.expiryTimers.values()) {
      clearTimeout(timer);
    }
    this.expiryTimers.clear();

    this.disconnectAllClients();
    this.ringEvents.length = 0;
    this.ringEventIds.clear();
  }
}

export const superAdminRealtimePublisher = SuperAdminRealtimePublisher.getInstance();
