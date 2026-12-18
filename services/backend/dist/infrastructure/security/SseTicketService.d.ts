import type { AuthenticatedUser } from '../../presentation/middleware/authenticate.js';
export type SseTicketAudience = 'dairy-admin-sse' | 'super-admin-sse' | 'customer-sse';
export interface SseTicketClaims {
    jti: string;
    userId: string;
    organizationId?: string;
    centerId?: string;
    centerIds?: string[];
    globalCustomerId?: string;
    role: string;
    actorType: 'STAFF' | 'CUSTOMER';
    fullName?: string;
    purpose: 'SSE_STREAM';
    aud: SseTicketAudience;
    iat: number;
    exp: number;
}
export declare class SseTicketService {
    private static instance;
    private readonly explicitSecret?;
    private consumedTickets;
    private cleanupInterval;
    private tableInitialized;
    private isDestroyed;
    private destroyPromise;
    private isPurgingTickets;
    private readonly inFlightBackgroundWork;
    constructor(secret?: string);
    private getSecret;
    private trackBackgroundWork;
    getInFlightBackgroundWorkCount(): number;
    static getInstance(): SseTicketService;
    ensureRedemptionTable(): Promise<void>;
    /**
     * Issues a short-lived (default 30s), purpose-specific SSE ticket.
     * Scoped strictly to the authenticated user, tenant, role, audience, and SSE streaming purpose.
     */
    issueTicket(user: AuthenticatedUser, ttlSeconds?: number, audience?: SseTicketAudience): string;
    /**
     * Verifies and immediately consumes an SSE ticket across multiple distributed backend instances.
     * Atomic shared redemption: Uses PostgreSQL sse_ticket_redemptions table with PRIMARY KEY (jti).
     * Two independent backend instances cannot accept the same ticket concurrently.
     * Restarting a backend node does NOT restore validity within its validity window.
     */
    verifyAndConsumeTicket(ticketStr: string, expectedAudience?: SseTicketAudience): Promise<AuthenticatedUser>;
    private purgeExpiredTickets;
    destroy(): Promise<void>;
}
export declare const sseTicketService: SseTicketService;
//# sourceMappingURL=SseTicketService.d.ts.map