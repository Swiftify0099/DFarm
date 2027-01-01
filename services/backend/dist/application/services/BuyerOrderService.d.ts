import { type BuyerOrderSellerType, type BuyerOrderStatus, type BuyerPaymentMethod, type CheckoutQuoteDTO } from '@dfarm/shared-types';
import type { BuyerAddressScope } from './BuyerAddressService.js';
export interface RequestedCheckoutItem {
    ownershipType: 'DAIRY_MILK' | 'DAIRY_STORE' | 'DFARM_STORE';
    productId: string;
    quantity: number;
    expectedUnitPrice?: number;
}
export declare class BuyerOrderService {
    /**
     * Computes a fresh, server-authoritative checkout quote with independent
     * seller-wise delivery coverage, pricing validation, slot validation, and
     * honest payment method eligibility. Never trusts client prices or seller IDs.
     */
    calculateQuote(scope: BuyerAddressScope, params: {
        addressId: string;
        items: RequestedCheckoutItem[];
        selectedSlots?: Record<string, string>;
    }): Promise<CheckoutQuoteDTO>;
    private compensateRestoreStock;
    /**
     * Atomically places a single Buyer Checkout, splits items into separate seller orders
     * (`DAIRY` vs `DFARM_STORE`), reserves/deducts inventory concurrency-safely, enforces
     * idempotency, validates payment availability, and emits seller-scoped notifications.
     */
    placeCheckout(scope: BuyerAddressScope, params: {
        idempotencyKey: string;
        addressId: string;
        items: RequestedCheckoutItem[];
        paymentMethod: BuyerPaymentMethod;
        selectedSlots?: Record<string, string>;
        confirmPriceChanges?: boolean;
        buyerName?: string | null;
        buyerPhone?: string | null;
        subscriptionId?: string | null;
    }): Promise<{
        isDuplicate: boolean;
        checkout: {
            id: any;
            checkoutRef: any;
            paymentMethod: any;
            paymentStatus: any;
            checkoutStatus: any;
            address: Record<string, unknown>;
            grandSubtotal: number;
            grandDeliveryCharge: number;
            grandTaxAmount: number;
            grandTotal: number;
            createdAt: string | null;
        };
        sellerOrders: {
            id: any;
            orderNumber: any;
            checkoutId: any;
            buyerMembershipId: any;
            sellerType: BuyerOrderSellerType;
            organizationId: any;
            sellerName: any;
            orderStatus: BuyerOrderStatus;
            paymentMethod: any;
            paymentStatus: any;
            deliverySlotCode: any;
            deliverySlotLabel: any;
            deliveryAddress: Record<string, unknown>;
            buyerName: any;
            buyerPhone: any;
            subtotalAmount: number;
            deliveryCharge: number;
            taxAmount: number;
            totalAmount: number;
            codAmountDue: number;
            codCollectedAt: string | null;
            deliveryAssigneeName: any;
            rejectionReason: any;
            cancellationReason: any;
            deliveredAt: string | null;
            subscriptionId: any;
            createdAt: string | null;
            updatedAt: string | null;
            items: {
                id: any;
                sourceType: any;
                productId: any;
                sku: any;
                productName: any;
                unit: any;
                packSize: any;
                quantity: number;
                unitPrice: number;
                lineTotal: number;
            }[];
            timeline: {
                id: any;
                previousStatus: any;
                newStatus: any;
                actorType: any;
                actorRole: any;
                reason: any;
                createdAt: string | null;
            }[];
            refunds: {
                id: any;
                refundRef: any;
                amount: number;
                reason: any;
                status: any;
                createdAt: string | null;
            }[];
        }[];
    }>;
    private hydrateSellerOrder;
    getBuyerCheckoutDetail(scope: BuyerAddressScope, checkoutId: string): Promise<{
        checkout: {
            id: any;
            checkoutRef: any;
            paymentMethod: any;
            paymentStatus: any;
            checkoutStatus: any;
            address: Record<string, unknown>;
            grandSubtotal: number;
            grandDeliveryCharge: number;
            grandTaxAmount: number;
            grandTotal: number;
            createdAt: string | null;
        };
        sellerOrders: {
            id: any;
            orderNumber: any;
            checkoutId: any;
            buyerMembershipId: any;
            sellerType: BuyerOrderSellerType;
            organizationId: any;
            sellerName: any;
            orderStatus: BuyerOrderStatus;
            paymentMethod: any;
            paymentStatus: any;
            deliverySlotCode: any;
            deliverySlotLabel: any;
            deliveryAddress: Record<string, unknown>;
            buyerName: any;
            buyerPhone: any;
            subtotalAmount: number;
            deliveryCharge: number;
            taxAmount: number;
            totalAmount: number;
            codAmountDue: number;
            codCollectedAt: string | null;
            deliveryAssigneeName: any;
            rejectionReason: any;
            cancellationReason: any;
            deliveredAt: string | null;
            subscriptionId: any;
            createdAt: string | null;
            updatedAt: string | null;
            items: {
                id: any;
                sourceType: any;
                productId: any;
                sku: any;
                productName: any;
                unit: any;
                packSize: any;
                quantity: number;
                unitPrice: number;
                lineTotal: number;
            }[];
            timeline: {
                id: any;
                previousStatus: any;
                newStatus: any;
                actorType: any;
                actorRole: any;
                reason: any;
                createdAt: string | null;
            }[];
            refunds: {
                id: any;
                refundRef: any;
                amount: number;
                reason: any;
                status: any;
                createdAt: string | null;
            }[];
        }[];
    }>;
    getBuyerCheckoutByIdempotencyKey(scope: BuyerAddressScope, idempotencyKey: string): Promise<{
        isDuplicate: boolean;
        checkout: {
            id: any;
            checkoutRef: any;
            paymentMethod: any;
            paymentStatus: any;
            checkoutStatus: any;
            address: Record<string, unknown>;
            grandSubtotal: number;
            grandDeliveryCharge: number;
            grandTaxAmount: number;
            grandTotal: number;
            createdAt: string | null;
        };
        sellerOrders: {
            id: any;
            orderNumber: any;
            checkoutId: any;
            buyerMembershipId: any;
            sellerType: BuyerOrderSellerType;
            organizationId: any;
            sellerName: any;
            orderStatus: BuyerOrderStatus;
            paymentMethod: any;
            paymentStatus: any;
            deliverySlotCode: any;
            deliverySlotLabel: any;
            deliveryAddress: Record<string, unknown>;
            buyerName: any;
            buyerPhone: any;
            subtotalAmount: number;
            deliveryCharge: number;
            taxAmount: number;
            totalAmount: number;
            codAmountDue: number;
            codCollectedAt: string | null;
            deliveryAssigneeName: any;
            rejectionReason: any;
            cancellationReason: any;
            deliveredAt: string | null;
            subscriptionId: any;
            createdAt: string | null;
            updatedAt: string | null;
            items: {
                id: any;
                sourceType: any;
                productId: any;
                sku: any;
                productName: any;
                unit: any;
                packSize: any;
                quantity: number;
                unitPrice: number;
                lineTotal: number;
            }[];
            timeline: {
                id: any;
                previousStatus: any;
                newStatus: any;
                actorType: any;
                actorRole: any;
                reason: any;
                createdAt: string | null;
            }[];
            refunds: {
                id: any;
                refundRef: any;
                amount: number;
                reason: any;
                status: any;
                createdAt: string | null;
            }[];
        }[];
    } | null>;
    listBuyerCheckouts(scope: BuyerAddressScope): Promise<{
        checkout: {
            id: any;
            checkoutRef: any;
            paymentMethod: any;
            paymentStatus: any;
            checkoutStatus: any;
            address: Record<string, unknown>;
            grandSubtotal: number;
            grandDeliveryCharge: number;
            grandTaxAmount: number;
            grandTotal: number;
            createdAt: string | null;
        };
        sellerOrders: {
            id: any;
            orderNumber: any;
            checkoutId: any;
            buyerMembershipId: any;
            sellerType: BuyerOrderSellerType;
            organizationId: any;
            sellerName: any;
            orderStatus: BuyerOrderStatus;
            paymentMethod: any;
            paymentStatus: any;
            deliverySlotCode: any;
            deliverySlotLabel: any;
            deliveryAddress: Record<string, unknown>;
            buyerName: any;
            buyerPhone: any;
            subtotalAmount: number;
            deliveryCharge: number;
            taxAmount: number;
            totalAmount: number;
            codAmountDue: number;
            codCollectedAt: string | null;
            deliveryAssigneeName: any;
            rejectionReason: any;
            cancellationReason: any;
            deliveredAt: string | null;
            subscriptionId: any;
            createdAt: string | null;
            updatedAt: string | null;
            items: {
                id: any;
                sourceType: any;
                productId: any;
                sku: any;
                productName: any;
                unit: any;
                packSize: any;
                quantity: number;
                unitPrice: number;
                lineTotal: number;
            }[];
            timeline: {
                id: any;
                previousStatus: any;
                newStatus: any;
                actorType: any;
                actorRole: any;
                reason: any;
                createdAt: string | null;
            }[];
            refunds: {
                id: any;
                refundRef: any;
                amount: number;
                reason: any;
                status: any;
                createdAt: string | null;
            }[];
        }[];
    }[]>;
    getBuyerOrderDetail(scope: BuyerAddressScope, orderId: string): Promise<{
        id: any;
        orderNumber: any;
        checkoutId: any;
        buyerMembershipId: any;
        sellerType: BuyerOrderSellerType;
        organizationId: any;
        sellerName: any;
        orderStatus: BuyerOrderStatus;
        paymentMethod: any;
        paymentStatus: any;
        deliverySlotCode: any;
        deliverySlotLabel: any;
        deliveryAddress: Record<string, unknown>;
        buyerName: any;
        buyerPhone: any;
        subtotalAmount: number;
        deliveryCharge: number;
        taxAmount: number;
        totalAmount: number;
        codAmountDue: number;
        codCollectedAt: string | null;
        deliveryAssigneeName: any;
        rejectionReason: any;
        cancellationReason: any;
        deliveredAt: string | null;
        subscriptionId: any;
        createdAt: string | null;
        updatedAt: string | null;
        items: {
            id: any;
            sourceType: any;
            productId: any;
            sku: any;
            productName: any;
            unit: any;
            packSize: any;
            quantity: number;
            unitPrice: number;
            lineTotal: number;
        }[];
        timeline: {
            id: any;
            previousStatus: any;
            newStatus: any;
            actorType: any;
            actorRole: any;
            reason: any;
            createdAt: string | null;
        }[];
        refunds: {
            id: any;
            refundRef: any;
            amount: number;
            reason: any;
            status: any;
            createdAt: string | null;
        }[];
    }>;
    listDairyOrders(organizationId: string, statusFilter?: string): Promise<{
        id: any;
        orderNumber: any;
        checkoutId: any;
        buyerMembershipId: any;
        sellerType: BuyerOrderSellerType;
        organizationId: any;
        sellerName: any;
        orderStatus: BuyerOrderStatus;
        paymentMethod: any;
        paymentStatus: any;
        deliverySlotCode: any;
        deliverySlotLabel: any;
        deliveryAddress: Record<string, unknown>;
        buyerName: any;
        buyerPhone: any;
        subtotalAmount: number;
        deliveryCharge: number;
        taxAmount: number;
        totalAmount: number;
        codAmountDue: number;
        codCollectedAt: string | null;
        deliveryAssigneeName: any;
        rejectionReason: any;
        cancellationReason: any;
        deliveredAt: string | null;
        subscriptionId: any;
        createdAt: string | null;
        updatedAt: string | null;
        items: {
            id: any;
            sourceType: any;
            productId: any;
            sku: any;
            productName: any;
            unit: any;
            packSize: any;
            quantity: number;
            unitPrice: number;
            lineTotal: number;
        }[];
        timeline: {
            id: any;
            previousStatus: any;
            newStatus: any;
            actorType: any;
            actorRole: any;
            reason: any;
            createdAt: string | null;
        }[];
        refunds: {
            id: any;
            refundRef: any;
            amount: number;
            reason: any;
            status: any;
            createdAt: string | null;
        }[];
    }[]>;
    getDairyOrderDetail(organizationId: string, orderId: string): Promise<{
        id: any;
        orderNumber: any;
        checkoutId: any;
        buyerMembershipId: any;
        sellerType: BuyerOrderSellerType;
        organizationId: any;
        sellerName: any;
        orderStatus: BuyerOrderStatus;
        paymentMethod: any;
        paymentStatus: any;
        deliverySlotCode: any;
        deliverySlotLabel: any;
        deliveryAddress: Record<string, unknown>;
        buyerName: any;
        buyerPhone: any;
        subtotalAmount: number;
        deliveryCharge: number;
        taxAmount: number;
        totalAmount: number;
        codAmountDue: number;
        codCollectedAt: string | null;
        deliveryAssigneeName: any;
        rejectionReason: any;
        cancellationReason: any;
        deliveredAt: string | null;
        subscriptionId: any;
        createdAt: string | null;
        updatedAt: string | null;
        items: {
            id: any;
            sourceType: any;
            productId: any;
            sku: any;
            productName: any;
            unit: any;
            packSize: any;
            quantity: number;
            unitPrice: number;
            lineTotal: number;
        }[];
        timeline: {
            id: any;
            previousStatus: any;
            newStatus: any;
            actorType: any;
            actorRole: any;
            reason: any;
            createdAt: string | null;
        }[];
        refunds: {
            id: any;
            refundRef: any;
            amount: number;
            reason: any;
            status: any;
            createdAt: string | null;
        }[];
    }>;
    listCentralOrders(statusFilter?: string): Promise<{
        id: any;
        orderNumber: any;
        checkoutId: any;
        buyerMembershipId: any;
        sellerType: BuyerOrderSellerType;
        organizationId: any;
        sellerName: any;
        orderStatus: BuyerOrderStatus;
        paymentMethod: any;
        paymentStatus: any;
        deliverySlotCode: any;
        deliverySlotLabel: any;
        deliveryAddress: Record<string, unknown>;
        buyerName: any;
        buyerPhone: any;
        subtotalAmount: number;
        deliveryCharge: number;
        taxAmount: number;
        totalAmount: number;
        codAmountDue: number;
        codCollectedAt: string | null;
        deliveryAssigneeName: any;
        rejectionReason: any;
        cancellationReason: any;
        deliveredAt: string | null;
        subscriptionId: any;
        createdAt: string | null;
        updatedAt: string | null;
        items: {
            id: any;
            sourceType: any;
            productId: any;
            sku: any;
            productName: any;
            unit: any;
            packSize: any;
            quantity: number;
            unitPrice: number;
            lineTotal: number;
        }[];
        timeline: {
            id: any;
            previousStatus: any;
            newStatus: any;
            actorType: any;
            actorRole: any;
            reason: any;
            createdAt: string | null;
        }[];
        refunds: {
            id: any;
            refundRef: any;
            amount: number;
            reason: any;
            status: any;
            createdAt: string | null;
        }[];
    }[]>;
    getCentralOrderDetail(orderId: string): Promise<{
        id: any;
        orderNumber: any;
        checkoutId: any;
        buyerMembershipId: any;
        sellerType: BuyerOrderSellerType;
        organizationId: any;
        sellerName: any;
        orderStatus: BuyerOrderStatus;
        paymentMethod: any;
        paymentStatus: any;
        deliverySlotCode: any;
        deliverySlotLabel: any;
        deliveryAddress: Record<string, unknown>;
        buyerName: any;
        buyerPhone: any;
        subtotalAmount: number;
        deliveryCharge: number;
        taxAmount: number;
        totalAmount: number;
        codAmountDue: number;
        codCollectedAt: string | null;
        deliveryAssigneeName: any;
        rejectionReason: any;
        cancellationReason: any;
        deliveredAt: string | null;
        subscriptionId: any;
        createdAt: string | null;
        updatedAt: string | null;
        items: {
            id: any;
            sourceType: any;
            productId: any;
            sku: any;
            productName: any;
            unit: any;
            packSize: any;
            quantity: number;
            unitPrice: number;
            lineTotal: number;
        }[];
        timeline: {
            id: any;
            previousStatus: any;
            newStatus: any;
            actorType: any;
            actorRole: any;
            reason: any;
            createdAt: string | null;
        }[];
        refunds: {
            id: any;
            refundRef: any;
            amount: number;
            reason: any;
            status: any;
            createdAt: string | null;
        }[];
    }>;
    /**
     * Idempotent stock restoration for cancelled / rejected / expired seller orders.
     * Ensures repeated calls NEVER restore stock twice.
     */
    releaseOrderReservationsIdempotent(sellerOrderId: string, reason: string): Promise<number>;
    transitionOrderStatus(params: {
        orderId: string;
        targetStatus: BuyerOrderStatus;
        actorType: 'CUSTOMER' | 'STAFF';
        actorRole: string;
        actorUserId: string;
        sellerScope: 'BUYER' | 'DAIRY' | 'DFARM_STORE';
        buyerMembershipId?: string;
        organizationId?: string | null;
        reason?: string | null;
        deliveryAssigneeName?: string | null;
    }): Promise<{
        id: any;
        orderNumber: any;
        checkoutId: any;
        buyerMembershipId: any;
        sellerType: BuyerOrderSellerType;
        organizationId: any;
        sellerName: any;
        orderStatus: BuyerOrderStatus;
        paymentMethod: any;
        paymentStatus: any;
        deliverySlotCode: any;
        deliverySlotLabel: any;
        deliveryAddress: Record<string, unknown>;
        buyerName: any;
        buyerPhone: any;
        subtotalAmount: number;
        deliveryCharge: number;
        taxAmount: number;
        totalAmount: number;
        codAmountDue: number;
        codCollectedAt: string | null;
        deliveryAssigneeName: any;
        rejectionReason: any;
        cancellationReason: any;
        deliveredAt: string | null;
        subscriptionId: any;
        createdAt: string | null;
        updatedAt: string | null;
        items: {
            id: any;
            sourceType: any;
            productId: any;
            sku: any;
            productName: any;
            unit: any;
            packSize: any;
            quantity: number;
            unitPrice: number;
            lineTotal: number;
        }[];
        timeline: {
            id: any;
            previousStatus: any;
            newStatus: any;
            actorType: any;
            actorRole: any;
            reason: any;
            createdAt: string | null;
        }[];
        refunds: {
            id: any;
            refundRef: any;
            amount: number;
            reason: any;
            status: any;
            createdAt: string | null;
        }[];
    }>;
    /**
     * Idempotently mirrors a Dairy buyer order COD cash inflow into the tenant's
     * dairy_cash_bank_entries register with durable central outbox tracking so
     * cross-DB transient failures are safely retried without duplicate entries.
     */
    mirrorDairyOrderCodToTenantCashBook(params: {
        orderId: string;
        orderNumber: string;
        organizationId: string;
        amount: number;
        buyerName?: string | null;
        actorUserId?: string | null;
        occurredAt: Date | string;
    }): Promise<{
        mirrored: boolean;
        cashBookEntryId: string | null;
        syncStatus: 'SYNCED' | 'PENDING';
    }>;
    /**
     * Idempotently mirrors a compensating OUTFLOW entry into the tenant's Cash & Bank Book
     * when a previously COD-collected Dairy buyer order is cancelled, rejected, or refunded.
     */
    mirrorDairyOrderCodReversalToTenantCashBook(params: {
        orderId: string;
        orderNumber: string;
        organizationId: string;
        amount: number;
        buyerName?: string | null;
        reason: string;
        actorUserId?: string | null;
        entryType: 'BUYER_ORDER_COD_REVERSAL' | 'BUYER_ORDER_REFUND';
        idempotencyKey: string;
    }): Promise<{
        mirrored: boolean;
        cashBookEntryId: string | null;
    }>;
    /**
     * Replays any PENDING cross-DB COD Cash Book sync outbox records idempotently.
     */
    reconcilePendingCodCashBookMirrors(): Promise<{
        attempted: number;
        synced: number;
    }>;
    confirmCodCollection(params: {
        orderId: string;
        sellerScope: 'DAIRY' | 'DFARM_STORE';
        organizationId?: string | null;
        actorUserId: string;
        actorRole: string;
    }): Promise<{
        id: any;
        orderNumber: any;
        checkoutId: any;
        buyerMembershipId: any;
        sellerType: BuyerOrderSellerType;
        organizationId: any;
        sellerName: any;
        orderStatus: BuyerOrderStatus;
        paymentMethod: any;
        paymentStatus: any;
        deliverySlotCode: any;
        deliverySlotLabel: any;
        deliveryAddress: Record<string, unknown>;
        buyerName: any;
        buyerPhone: any;
        subtotalAmount: number;
        deliveryCharge: number;
        taxAmount: number;
        totalAmount: number;
        codAmountDue: number;
        codCollectedAt: string | null;
        deliveryAssigneeName: any;
        rejectionReason: any;
        cancellationReason: any;
        deliveredAt: string | null;
        subscriptionId: any;
        createdAt: string | null;
        updatedAt: string | null;
        items: {
            id: any;
            sourceType: any;
            productId: any;
            sku: any;
            productName: any;
            unit: any;
            packSize: any;
            quantity: number;
            unitPrice: number;
            lineTotal: number;
        }[];
        timeline: {
            id: any;
            previousStatus: any;
            newStatus: any;
            actorType: any;
            actorRole: any;
            reason: any;
            createdAt: string | null;
        }[];
        refunds: {
            id: any;
            refundRef: any;
            amount: number;
            reason: any;
            status: any;
            createdAt: string | null;
        }[];
    }>;
    releaseExpiredReservationsOnce(): Promise<{
        expiredOrders: number;
    }>;
}
export declare const buyerOrderService: BuyerOrderService;
//# sourceMappingURL=BuyerOrderService.d.ts.map