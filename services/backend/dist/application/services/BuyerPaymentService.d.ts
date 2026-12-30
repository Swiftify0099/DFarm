import { type BuyerPaymentMethod } from '@dfarm/shared-types';
/**
 * Provider-agnostic Buyer Payment & Webhook Verification Service.
 *
 * IMPORTANT: No payment gateway SDK (Razorpay/Stripe/Cashfree/PhonePe) is installed
 * or configured in this repository. Online payment stays truthfully unavailable
 * (HTTP 503 PAYMENT_PROVIDER_NOT_CONFIGURED) until real BUYER_PAYMENT_PROVIDER and
 * BUYER_PAYMENT_WEBHOOK_SECRET credentials are provisioned. Never fabricates payment success.
 */
export declare class BuyerPaymentService {
    getProviderConfig(): {
        configured: boolean;
        provider: string | null;
        webhookSecret: string | null;
    };
    isOnlinePaymentConfigured(): boolean;
    getAvailablePaymentMethods(params: {
        allSellersSupportCod: boolean;
        allSellersSupportOnline: boolean;
    }): {
        method: BuyerPaymentMethod;
        available: boolean;
        reason: string | null;
    }[];
    verifyWebhookSignature(rawBody: string, signatureHeader: string): void;
    /**
     * Processes a signature-verified webhook event with replay protection,
     * exact amount/currency validation, and late-payment-after-expiry refusal.
     */
    processVerifiedWebhook(params: {
        provider: string;
        eventId: string;
        eventType: string;
        rawBody: string;
        providerOrderRef: string;
        providerPaymentRef?: string | null;
        amount: number;
        currency: string;
        outcome: 'CAPTURED' | 'FAILED';
    }): Promise<{
        duplicate: boolean;
        status: string;
        checkoutId?: string;
    }>;
    /**
     * Initiates an audited, idempotent refund for a specific seller order allocation.
     * Never marks refund COMPLETED prior to payment-provider confirmation.
     */
    initiateRefund(params: {
        sellerOrderId: string;
        amount: number;
        reason: string;
        idempotencyKey: string;
        actorUserId: string;
        organizationId?: string | null;
        sellerTypeScope: 'DAIRY' | 'DFARM_STORE';
    }): Promise<{
        refund: any;
        isDuplicate: boolean;
    }>;
}
export declare const buyerPaymentService: BuyerPaymentService;
//# sourceMappingURL=BuyerPaymentService.d.ts.map