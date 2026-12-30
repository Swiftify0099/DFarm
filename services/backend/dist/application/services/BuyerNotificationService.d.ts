export type BuyerNotificationRecipientType = 'BUYER' | 'DAIRY_ADMIN' | 'PLATFORM_ADMIN';
export interface EmitNotificationInput {
    dedupeKey: string;
    recipientType: BuyerNotificationRecipientType;
    recipientOrgId?: string | null;
    recipientBuyerMembershipId?: string | null;
    eventType: string;
    title: string;
    message: string;
    payload?: Record<string, unknown>;
}
export declare class BuyerNotificationService {
    /**
     * Durable, idempotent in-app notification outbox insert.
     * Never claims SMS/push delivery unless a verified provider confirms it.
     */
    emit(input: EmitNotificationInput): Promise<{
        created: boolean;
    }>;
    listForBuyer(buyerMembershipId: string): Promise<{
        id: any;
        type: any;
        title: any;
        message: any;
        read: boolean;
        createdAt: string | null;
    }[]>;
    markReadForBuyer(buyerMembershipId: string, notificationId: string): Promise<boolean>;
    listForDairy(organizationId: string): Promise<{
        id: any;
        eventType: any;
        title: any;
        message: any;
        isRead: boolean;
        createdAt: string | null;
    }[]>;
    listForPlatform(): Promise<{
        id: any;
        eventType: any;
        title: any;
        message: any;
        isRead: boolean;
        createdAt: string | null;
    }[]>;
}
export declare const buyerNotificationService: BuyerNotificationService;
//# sourceMappingURL=BuyerNotificationService.d.ts.map