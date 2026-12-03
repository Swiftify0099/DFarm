import type { Response } from 'express';
export type SuperAdminEventType = 'SUPPORT_SESSION_CREATED' | 'SUPPORT_SESSION_REVOKED' | 'SUPPORT_SESSION_EXPIRED' | 'ALERT_CREATED' | 'ALERT_ACKNOWLEDGED' | 'ALERT_RESOLVED' | 'DAIRY_CREATED' | 'DAIRY_ACTIVATED' | 'DAIRY_SUSPENDED' | 'DAIRY_REACTIVATED' | 'DAIRY_UPDATED' | 'DAIRY_DEPROVISIONED' | 'RESYNC_REQUIRED';
export interface SuperAdminRealtimeEvent {
    eventId: string;
    eventType: SuperAdminEventType;
    schemaVersion: number;
    entityId: string;
    occurredAt: string;
    payload: Record<string, unknown>;
}
/**
 * Lightweight control-plane SSE event publisher for Super Admin console.
 * Replaces continuous shell polling for support sessions, platform alerts,
 * and dairy onboarding/lifecycle status updates.
 */
export declare class SuperAdminRealtimePublisher {
    private static instance;
    private readonly clients;
    private readonly ringEvents;
    private readonly ringEventIds;
    private readonly expiryTimers;
    private heartbeatInterval;
    private isDestroyed;
    private constructor();
    static getInstance(): SuperAdminRealtimePublisher;
    private sanitizePayload;
    private appendToRingBuffer;
    private sendSseFrame;
    private sendKeepAlivePing;
    getConnectedClientCount(): number;
    registerClient(params: {
        userId: string;
        role: string;
        res: Response;
        lastEventId?: string;
    }): {
        clientId: string;
        unregister: () => void;
    };
    private replayMissedEvents;
    broadcast(eventData: {
        eventId?: string;
        eventType: Exclude<SuperAdminEventType, 'RESYNC_REQUIRED'>;
        entityId: string;
        payload?: Record<string, unknown>;
        occurredAt?: string;
    }): SuperAdminRealtimeEvent | null;
    scheduleSupportSessionExpiry(sessionId: string, expiresAtIso: string, dairyId?: string): void;
    clearSupportSessionExpiry(sessionId: string): void;
    disconnectAllClients(): void;
    destroy(): void;
}
export declare const superAdminRealtimePublisher: SuperAdminRealtimePublisher;
//# sourceMappingURL=SuperAdminRealtimePublisher.d.ts.map