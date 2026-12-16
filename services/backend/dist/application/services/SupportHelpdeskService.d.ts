import type { PlatformSupportTicketDTO, SupportNotificationDTO, SupportSlaConfigDTO, SupportSlaReportDTO, SupportTicketAttachmentDTO, SupportTicketCategory, SupportTicketCommentDTO, SupportTicketDTO, SupportTicketHistoryDTO, SupportTicketPriority, SupportTicketStatus } from '@dfarm/shared-types';
export interface SupportActorContext {
    userId: string;
    customerId?: string | null;
    role?: string;
    actorType: 'STAFF' | 'CUSTOMER';
    fullName?: string;
    centerId?: string | null;
    centerIds?: string[] | null;
    permissions?: readonly string[] | null;
}
export declare function normalizeTicketStatus(status?: string | null): string;
export declare class SupportHelpdeskService {
    private rejectPlatformActor;
    private resolveCustomerIdInTx;
    private resolveStaffScopeInTx;
    private assertTicketReadWriteAccess;
    private getSlaConfigForPriorityInTx;
    private recordHistoryInTx;
    private dispatchNotificationInTx;
    private pauseSlaInTx;
    private resumeSlaInTx;
    getSlaConfigs(organizationId: string): Promise<SupportSlaConfigDTO[]>;
    upsertSlaConfig(organizationId: string, actorId: string, input: {
        priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
        firstResponseMinutes: number;
        resolutionMinutes: number;
        escalationMinutes: number;
        autoEscalateEnabled?: boolean;
        warningThresholdPercent?: number;
        pauseOnWaitingCustomer?: boolean;
    }): Promise<SupportSlaConfigDTO[]>;
    createTicket(organizationId: string, actor: SupportActorContext, input: {
        centerId?: string | null;
        category: SupportTicketCategory | string;
        subcategory?: string | null;
        priority: SupportTicketPriority | string;
        subject: string;
        description: string;
        attachmentNames?: string[];
    }): Promise<SupportTicketDTO>;
    listTickets(organizationId: string, filters?: {
        status?: string;
        category?: string;
        priority?: string;
        centerId?: string;
        assignedToMe?: boolean;
        unassigned?: boolean;
        escalated?: boolean;
        slaBreached?: boolean;
        search?: string;
        restrictToCustomerOrUserId?: string;
        actor?: SupportActorContext;
    }): Promise<SupportTicketDTO[]>;
    getTicketDetail(organizationId: string, ticketId: string, isFarmer: boolean, actorId?: string, actorContext?: SupportActorContext): Promise<{
        ticket: {
            attachmentCount: number;
            id: string;
            ticketNumber: string;
            organizationId: string;
            centerId?: string | null;
            centerName?: string | null;
            requesterUserId?: string | null;
            requesterCustomerId?: string | null;
            requesterActorType: "STAFF" | "FARMER";
            requesterRoleSnapshot?: string;
            requesterName: string;
            category: SupportTicketCategory | string;
            subcategory?: string | null;
            priority: SupportTicketPriority | string;
            status: SupportTicketStatus | string;
            subject: string;
            description: string;
            attachmentNames: string[];
            assignedToUserId?: string | null;
            assignedToName?: string | null;
            assignedAt?: string | null;
            escalationLevel: number;
            escalationTarget?: "NONE" | "INTERNAL" | "PLATFORM" | string;
            escalationReason?: string | null;
            escalatedAt?: string | null;
            escalatedToPlatformAt?: string | null;
            platformQueueStatus?: string | null;
            platformTeam?: string | null;
            platformAssignedName?: string | null;
            platformResolvedAt?: string | null;
            platformResolutionNote?: string | null;
            resolutionSummary?: string | null;
            resolvedByName?: string | null;
            closureReason?: string | null;
            rejectionReason?: string | null;
            reopenCount?: number;
            reopenedAt?: string | null;
            reopenedByName?: string | null;
            slaResponseDueAt?: string | null;
            slaResolutionDueAt?: string | null;
            slaEscalationDueAt?: string | null;
            slaPausedAt?: string | null;
            slaPausedReason?: string | null;
            slaTotalPausedSeconds?: number;
            slaResponseBreachedAt?: string | null;
            slaResolutionBreachedAt?: string | null;
            slaBreachedFlag?: boolean;
            firstRespondedAt?: string | null;
            lastPublicReplyAt?: string | null;
            resolvedAt?: string | null;
            closedAt?: string | null;
            createdAt: string;
            updatedAt: string;
        };
        comments: SupportTicketCommentDTO[];
        messages: SupportTicketCommentDTO[];
        attachments: SupportTicketAttachmentDTO[];
        history: SupportTicketHistoryDTO[];
    }>;
    addComment(organizationId: string, ticketId: string, actor: SupportActorContext, input: {
        message: string;
        isInternalNote?: boolean;
        isInternal?: boolean;
        visibilityScope?: 'PUBLIC' | 'INTERNAL_DAIRY' | 'PLATFORM_SHARED';
        attachmentNames?: string[];
        idempotencyKey?: string;
    }): Promise<SupportTicketCommentDTO>;
    updateTicketWorkflow(organizationId: string, ticketId: string, actorOrId: string | SupportActorContext, patch: {
        status?: SupportTicketStatus | string;
        priority?: SupportTicketPriority | string;
        assignedToUserId?: string | null;
        assignedToName?: string | null;
        escalate?: boolean;
        escalationTarget?: 'NONE' | 'INTERNAL' | 'PLATFORM';
        escalationReason?: string;
        resolutionSummary?: string;
        reason?: string;
        duplicateOfTicketId?: string | null;
        idempotencyKey?: string;
    }): Promise<SupportTicketDTO>;
    closeTicketByActor(organizationId: string, ticketId: string, actor: SupportActorContext, reason?: string): Promise<SupportTicketDTO>;
    reopenTicket(organizationId: string, ticketId: string, actor: SupportActorContext, reason: string): Promise<SupportTicketDTO>;
    uploadAttachment(organizationId: string, ticketId: string, actor: SupportActorContext, input: {
        commentId?: string | null;
        filename: string;
        mimeType: string;
        contentBase64: string;
        isInternalOnly?: boolean;
    }): Promise<SupportTicketAttachmentDTO>;
    getAuthorizedAttachmentDownload(organizationId: string, ticketId: string, attachmentId: string, actor: SupportActorContext, signedToken?: string): Promise<{
        metadata: SupportTicketAttachmentDTO;
        buffer: Buffer;
        signedUrl: string;
    }>;
    createSignedAttachmentUrl(organizationId: string, ticketId: string, attachmentId: string, actor: SupportActorContext): Promise<{
        attachmentId: string;
        signedUrl: string;
        expiresAt: string;
    }>;
    private insertSlaBreachEventIfNewInTx;
    evaluateSlaBreaches(organizationId: string, nowOverrideMs?: number, options?: {
        actor?: SupportActorContext;
        centerId?: string;
    }): Promise<{
        warningsRecorded: number;
        breachesRecorded: number;
    }>;
    emitNotificationWithDedupe(organizationId: string, ticketId: string, params: {
        eventType: 'TICKET_CREATED' | 'PUBLIC_REPLY' | 'ASSIGNED' | 'ESCALATED' | 'RESOLVED' | 'REOPENED' | 'CLOSED' | 'SLA_BREACH_WARNING' | 'SLA_BREACHED';
        dedupeKey: string;
        recipientActorType: 'FARMER' | 'DAIRY_STAFF' | 'PLATFORM_SUPPORT';
        recipientUserId?: string | null;
        recipientCustomerId?: string | null;
        title: string;
        bodyPreview: string;
        isInternalOrRestricted?: boolean;
    }): Promise<{
        delivered: boolean;
        deduplicated: boolean;
    }>;
    listStaffNotifications(organizationId: string, userId?: string): Promise<SupportNotificationDTO[]>;
    listKbArticles(organizationId: string, category?: string, search?: string): Promise<{
        id: any;
        category: any;
        subcategory: any;
        title: any;
        titleMr: any;
        body: any;
        bodyMr: any;
        tags: string[];
        source: string;
    }[]>;
    createKbArticle(organizationId: string, actorId: string, input: {
        category: string;
        subcategory?: string | null;
        title: string;
        titleMr?: string | null;
        body: string;
        bodyMr?: string | null;
        tags?: string[];
    }): Promise<any>;
    /**
     * Read-only Support SLA analytics query.
     * Never performs SLA breach writes, ticket mutations, history inserts, or notification dispatches.
     * Always enforces server-side actor and center scope via resolveStaffScopeInTx.
     */
    getAnalytics(organizationId: string, filters?: {
        centerId?: string;
        requestedAll?: boolean;
        fromDate?: string;
        toDate?: string;
        actor?: SupportActorContext;
    }): Promise<SupportSlaReportDTO & {
        byStatus: Record<string, number>;
    }>;
    private listActiveDairyDirectoryForPlatform;
    listPlatformEscalatedTickets(filters?: {
        dairyId?: string;
        priority?: string;
        platformQueueStatus?: string;
    }): Promise<PlatformSupportTicketDTO[]>;
    getPlatformTicketDetail(organizationId: string, ticketId: string): Promise<{
        ticket: {
            id: any;
            ticketNumber: any;
            organizationId: string;
            dairyName: string;
            dairyCode: string | null;
            category: any;
            subcategory: any;
            priority: any;
            status: string;
            platformQueueStatus: any;
            platformTeam: any;
            platformAssignedUserId: any;
            platformAssignedName: any;
            subject: any;
            description: any;
            requesterActorType: any;
            requesterRoleSnapshot: any;
            requesterLabel: string;
            escalationLevel: number;
            escalationReason: any;
            escalatedToPlatformAt: string | null;
            platformResolvedAt: string | null;
            platformResolutionNote: any;
            slaResponseDueAt: string | null;
            slaResolutionDueAt: string | null;
            slaBreachedFlag: boolean;
            createdAt: string;
            updatedAt: string;
        };
        messages: SupportTicketCommentDTO[];
        history: SupportTicketHistoryDTO[];
        attachments: SupportTicketAttachmentDTO[];
    }>;
    replyFromPlatformSupport(organizationId: string, ticketId: string, platformActor: {
        userId: string;
        fullName?: string;
        role?: string;
    }, input: {
        message: string;
        shareWithDairyOnly?: boolean;
        requestAdditionalInfo?: boolean;
    }): Promise<SupportTicketCommentDTO>;
    escalatePlatformTeam(organizationId: string, ticketId: string, platformActor: {
        userId: string;
        fullName?: string;
        role?: string;
    }, input: {
        platformTeam: string;
        reason: string;
    }): Promise<{
        ticket: {
            id: any;
            ticketNumber: any;
            organizationId: string;
            dairyName: string;
            dairyCode: string | null;
            category: any;
            subcategory: any;
            priority: any;
            status: string;
            platformQueueStatus: any;
            platformTeam: any;
            platformAssignedUserId: any;
            platformAssignedName: any;
            subject: any;
            description: any;
            requesterActorType: any;
            requesterRoleSnapshot: any;
            requesterLabel: string;
            escalationLevel: number;
            escalationReason: any;
            escalatedToPlatformAt: string | null;
            platformResolvedAt: string | null;
            platformResolutionNote: any;
            slaResponseDueAt: string | null;
            slaResolutionDueAt: string | null;
            slaBreachedFlag: boolean;
            createdAt: string;
            updatedAt: string;
        };
        messages: SupportTicketCommentDTO[];
        history: SupportTicketHistoryDTO[];
        attachments: SupportTicketAttachmentDTO[];
    }>;
    resolvePlatformTicket(organizationId: string, ticketId: string, platformActor: {
        userId: string;
        fullName?: string;
        role?: string;
    }, resolutionNote: string): Promise<{
        ticket: {
            id: any;
            ticketNumber: any;
            organizationId: string;
            dairyName: string;
            dairyCode: string | null;
            category: any;
            subcategory: any;
            priority: any;
            status: string;
            platformQueueStatus: any;
            platformTeam: any;
            platformAssignedUserId: any;
            platformAssignedName: any;
            subject: any;
            description: any;
            requesterActorType: any;
            requesterRoleSnapshot: any;
            requesterLabel: string;
            escalationLevel: number;
            escalationReason: any;
            escalatedToPlatformAt: string | null;
            platformResolvedAt: string | null;
            platformResolutionNote: any;
            slaResponseDueAt: string | null;
            slaResolutionDueAt: string | null;
            slaBreachedFlag: boolean;
            createdAt: string;
            updatedAt: string;
        };
        messages: SupportTicketCommentDTO[];
        history: SupportTicketHistoryDTO[];
        attachments: SupportTicketAttachmentDTO[];
    }>;
}
export declare const supportHelpdeskService: SupportHelpdeskService;
//# sourceMappingURL=SupportHelpdeskService.d.ts.map