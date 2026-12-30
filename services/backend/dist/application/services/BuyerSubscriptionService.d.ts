import type { BuyerAddressScope } from './BuyerAddressService.js';
export declare class BuyerSubscriptionService {
    private mapRow;
    createSubscription(scope: BuyerAddressScope, params: {
        sourceType: 'DAIRY_MILK' | 'DAIRY_STORE' | 'DFARM_STORE';
        productId: string;
        quantity: number;
        frequency: string;
        addressId: string;
        startDate: string;
        deliverySlotCode?: string | null;
        paymentMethod?: 'COD';
    }): Promise<{
        id: any;
        subscriptionRef: any;
        sellerType: any;
        organizationId: any;
        sellerName: any;
        sourceType: any;
        productId: any;
        sku: any;
        productName: any;
        unit: any;
        quantity: number;
        frequency: any;
        deliverySlotCode: any;
        deliverySlotLabel: any;
        addressId: any;
        paymentMethod: any;
        status: any;
        startDate: string;
        nextRunDate: string;
        skippedDates: string[];
        createdAt: string | null;
        executions: {
            id: any;
            scheduledDate: string;
            executionStatus: any;
            sellerOrderId: any;
            failureReason: any;
            executedAt: string | null;
        }[];
    }>;
    listForBuyer(scope: BuyerAddressScope): Promise<{
        id: any;
        subscriptionRef: any;
        sellerType: any;
        organizationId: any;
        sellerName: any;
        sourceType: any;
        productId: any;
        sku: any;
        productName: any;
        unit: any;
        quantity: number;
        frequency: any;
        deliverySlotCode: any;
        deliverySlotLabel: any;
        addressId: any;
        paymentMethod: any;
        status: any;
        startDate: string;
        nextRunDate: string;
        skippedDates: string[];
        createdAt: string | null;
        executions: {
            id: any;
            scheduledDate: string;
            executionStatus: any;
            sellerOrderId: any;
            failureReason: any;
            executedAt: string | null;
        }[];
    }[]>;
    private getOwned;
    updateStatus(scope: BuyerAddressScope, id: string, status: 'ACTIVE' | 'PAUSED' | 'CANCELLED'): Promise<{
        id: any;
        subscriptionRef: any;
        sellerType: any;
        organizationId: any;
        sellerName: any;
        sourceType: any;
        productId: any;
        sku: any;
        productName: any;
        unit: any;
        quantity: number;
        frequency: any;
        deliverySlotCode: any;
        deliverySlotLabel: any;
        addressId: any;
        paymentMethod: any;
        status: any;
        startDate: string;
        nextRunDate: string;
        skippedDates: string[];
        createdAt: string | null;
        executions: {
            id: any;
            scheduledDate: string;
            executionStatus: any;
            sellerOrderId: any;
            failureReason: any;
            executedAt: string | null;
        }[];
    }>;
    skipDate(scope: BuyerAddressScope, id: string, isoDate: string): Promise<{
        id: any;
        subscriptionRef: any;
        sellerType: any;
        organizationId: any;
        sellerName: any;
        sourceType: any;
        productId: any;
        sku: any;
        productName: any;
        unit: any;
        quantity: number;
        frequency: any;
        deliverySlotCode: any;
        deliverySlotLabel: any;
        addressId: any;
        paymentMethod: any;
        status: any;
        startDate: string;
        nextRunDate: string;
        skippedDates: string[];
        createdAt: string | null;
        executions: {
            id: any;
            scheduledDate: string;
            executionStatus: any;
            sellerOrderId: any;
            failureReason: any;
            executedAt: string | null;
        }[];
    }>;
    /**
     * Idempotent scheduled runner compatible with cron/external triggers & serverless runtimes.
     * Safe against duplicate/concurrent runs via UNIQUE (subscription_id, scheduled_date).
     */
    runDueSubscriptionsOnce(targetDateIso?: string): Promise<{
        processed: number;
        ordersCreated: number;
        skipped: number;
        failed: number;
    }>;
}
export declare const buyerSubscriptionService: BuyerSubscriptionService;
//# sourceMappingURL=BuyerSubscriptionService.d.ts.map