export declare const BUYER_ORDER_SELLER_TYPES: readonly ["DAIRY", "DFARM_STORE"];
export type BuyerOrderSellerType = (typeof BUYER_ORDER_SELLER_TYPES)[number];
export declare const BUYER_ORDER_STATUSES: readonly ["PENDING_PAYMENT", "PLACED", "ACCEPTED", "PREPARING", "READY_FOR_DISPATCH", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED", "REJECTED"];
export type BuyerOrderStatus = (typeof BUYER_ORDER_STATUSES)[number];
export declare const BUYER_CHECKOUT_STATUSES: readonly ["PENDING_PAYMENT", "PLACED", "PARTIALLY_CANCELLED", "CANCELLED", "COMPLETED", "PAYMENT_FAILED"];
export type BuyerCheckoutStatus = (typeof BUYER_CHECKOUT_STATUSES)[number];
export declare const BUYER_PAYMENT_METHODS: readonly ["COD", "ONLINE"];
export type BuyerPaymentMethod = (typeof BUYER_PAYMENT_METHODS)[number];
export declare const BUYER_PAYMENT_STATUSES: readonly ["PENDING", "COD_PENDING", "COD_COLLECTED", "AUTHORIZED", "PAID", "FAILED", "REFUND_PENDING", "PARTIALLY_REFUNDED", "REFUNDED"];
export type BuyerPaymentStatus = (typeof BUYER_PAYMENT_STATUSES)[number];
export declare const BUYER_REFUND_STATUSES: readonly ["INITIATED", "PROCESSING", "FAILED", "COMPLETED"];
export type BuyerRefundStatus = (typeof BUYER_REFUND_STATUSES)[number];
export declare const BUYER_SUBSCRIPTION_FREQUENCIES: readonly ["DAILY", "ALTERNATE_DAYS", "WEEKLY"];
export type BuyerSubscriptionFrequency = (typeof BUYER_SUBSCRIPTION_FREQUENCIES)[number];
export declare const BUYER_SUBSCRIPTION_STATUSES: readonly ["ACTIVE", "PAUSED", "CANCELLED"];
export type BuyerSubscriptionStatus = (typeof BUYER_SUBSCRIPTION_STATUSES)[number];
/**
 * Authoritative server-side order state transition allow-list.
 * Prevents arbitrary state jumps across both Dairy and DFarm Central Store fulfilment.
 */
export declare const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<BuyerOrderStatus, readonly BuyerOrderStatus[]>;
export interface DeliverySlotDTO {
    code: string;
    label: string;
    startTime: string;
    endTime: string;
    isActive: boolean;
}
export interface SellerDeliveryPolicyDTO {
    sellerType: BuyerOrderSellerType;
    organizationId: string | null;
    sellerName: string;
    deliveryEnabled: boolean;
    serviceablePinCodes: string[];
    codEnabled: boolean;
    onlinePaymentEnabled: boolean;
    deliveryCharge: number;
    freeDeliveryMinOrder: number | null;
    taxRatePercent: number;
    slots: DeliverySlotDTO[];
    subscriptionsEnabled: boolean;
    cartExpiryMinutes?: number | null;
    updatedAt: string | null;
}
export interface CheckoutSellerQuoteDTO {
    sellerType: BuyerOrderSellerType;
    sellerId: string;
    sellerName: string;
    isDeliverable: boolean;
    undeliverableReason: string | null;
    codEligible: boolean;
    onlinePaymentEligible: boolean;
    availableSlots: DeliverySlotDTO[];
    selectedSlotCode: string | null;
    subtotal: number;
    deliveryCharge: number;
    taxAmount: number;
    totalAmount: number;
    items: {
        sourceType: 'DAIRY_MILK' | 'DAIRY_STORE' | 'DFARM_STORE';
        productId: string;
        sku: string;
        name: string;
        unit: string;
        packSize: string | null;
        quantity: number;
        unitPrice: number;
        expectedUnitPrice: number | null;
        priceChanged: boolean;
        lineTotal: number;
        availableStock: number | null;
        isAvailable: boolean;
        issue: string | null;
    }[];
}
export interface CheckoutQuoteDTO {
    addressId: string;
    addressPinCode: string;
    formattedAddress: string;
    canProceed: boolean;
    blockingReasons: string[];
    hasPriceChanges: boolean;
    availablePaymentMethods: {
        method: BuyerPaymentMethod;
        available: boolean;
        reason: string | null;
    }[];
    sellerGroups: CheckoutSellerQuoteDTO[];
    grandSubtotal: number;
    grandDeliveryCharge: number;
    grandTaxAmount: number;
    grandTotal: number;
    quoteSignature: string;
    quotedAt: string;
}
//# sourceMappingURL=orders.d.ts.map