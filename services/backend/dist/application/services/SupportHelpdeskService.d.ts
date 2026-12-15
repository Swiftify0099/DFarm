import type { SupportTicketCategory, SupportTicketCommentDTO, SupportTicketDTO, SupportTicketPriority, SupportTicketStatus } from '@dfarm/shared-types';
export declare class SupportHelpdeskService {
    getSlaConfigs(organizationId: string): Promise<{
        priority: SupportTicketPriority;
        firstResponseMinutes: number;
        resolutionMinutes: number;
        escalationMinutes: number;
    }[]>;
    upsertSlaConfig(organizationId: string, actorId: string, input: {
        priority: SupportTicketPriority;
        firstResponseMinutes: number;
        resolutionMinutes: number;
        escalationMinutes: number;
    }): Promise<{
        priority: SupportTicketPriority;
        firstResponseMinutes: number;
        resolutionMinutes: number;
        escalationMinutes: number;
    }[]>;
    createTicket(organizationId: string, actor: {
        userId: string;
        customerId?: string | null;
        actorType: 'STAFF' | 'CUSTOMER';
        fullName?: string;
        centerId?: string | null;
    }, input: {
        centerId?: string | null;
        category: SupportTicketCategory;
        priority: SupportTicketPriority;
        subject: string;
        description: string;
        attachmentNames?: string[];
    }): Promise<SupportTicketDTO>;
    listTickets(organizationId: string, filters: {
        status?: string;
        category?: string;
        priority?: string;
        restrictToCustomerOrUserId?: string;
    }): Promise<SupportTicketDTO[]>;
    getTicketDetail(organizationId: string, ticketId: string, isFarmer: boolean, farmerId?: string): Promise<{
        ticket: SupportTicketDTO;
        comments: SupportTicketCommentDTO[];
    }>;
    addComment(organizationId: string, ticketId: string, actor: {
        userId: string;
        customerId?: string | null;
        role: string;
        actorType: 'STAFF' | 'CUSTOMER';
        fullName?: string;
    }, input: {
        message: string;
        isInternalNote?: boolean;
        attachmentNames?: string[];
    }): Promise<SupportTicketCommentDTO>;
    updateTicketWorkflow(organizationId: string, ticketId: string, actorId: string, patch: {
        status?: SupportTicketStatus;
        assignedToUserId?: string | null;
        assignedToName?: string | null;
        escalate?: boolean;
        escalationReason?: string;
    }): Promise<SupportTicketDTO>;
    listKbArticles(organizationId: string): Promise<{
        id: any;
        category: any;
        title: any;
        titleMr: any;
        body: any;
        bodyMr: any;
        tags: any;
        source: string;
    }[]>;
    createKbArticle(organizationId: string, actorId: string, input: {
        category: string;
        title: string;
        titleMr?: string;
        body: string;
        bodyMr?: string;
        tags?: string[];
    }): Promise<any>;
    getAnalytics(organizationId: string): Promise<{
        totalTickets: number;
        openCount: number;
        escalatedCount: number;
        resolvedCount: number;
        slaBreachedCount: number;
        byStatus: Record<string, number>;
        byPriority: Record<string, number>;
        byCategory: Record<string, number>;
    }>;
}
export declare const supportHelpdeskService: SupportHelpdeskService;
//# sourceMappingURL=SupportHelpdeskService.d.ts.map