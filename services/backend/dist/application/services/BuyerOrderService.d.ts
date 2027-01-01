import { type BuyerOrderSellerType, type BuyerOrderStatus, type BuyerPaymentMethod, type CheckoutQuoteDTO } from '@dfarm/shared-types';
import type { BuyerAddressScope } from './BuyerAddressService.js';
export interface RequestedCheckoutItem {
    ownershipType: 'DAIRY_MILK' | 'DAIRY_STORE' | 'DFARM_STORE';
    productId: string;
    quantity: number;
    expectedUnitPrice?: number;
}
interface StockDeductionRecord {
    attemptId: string;
    checkoutIdempotencyKey: string | null;
    sourceType: 'DAIRY_STORE' | 'DFARM_STORE';
    organizationId: string | null;
    productId: string;
    quantity: string;
    reason: string;
    actorUserId: string;
}
export interface StockCompensationBatchResult {
    attempted: number;
    completed: number;
    pending: number;
    permanentFailure: number;
    jobIds: string[];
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
    /**
     * Durably stages and executes stock restoration compensation for deductions that
     * committed independently of a failed transaction (e.g. DAIRY_STORE before a
     * control-plane failure) or explicit ownership-routed DFARM_STORE compensation.
     *
     * NEVER silently swallows errors: every intent is persisted to
     * buyer_stock_compensation_jobs with a stable unique idempotency key, errors are
     * classified and logged via logger.error, and transient failures remain PENDING
     * for controlled scheduler recovery.
     */
    compensateRestoreStock(deductions: StockDeductionRecord[]): Promise<StockCompensationBatchResult>;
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
    private computeCheckoutStatusFromOrders;
    /**
     * Executes reservation claim + durable compensation intent staging inside the caller's
     * open control-plane transaction (holding canonical locks: checkout -> payment_tx -> orders -> reservations).
     *
     * - DFARM_STORE restorations execute atomically INSIDE the same transaction alongside the claim.
     * - DAIRY_STORE restorations stage a durable PENDING buyer_stock_compensation_jobs intent inside
     *   this transaction and return its jobId for immediate post-commit execution (+ scheduler retry on failure).
     */
    private claimAndStageOrderReservationReleasesTx;
    /**
     * Idempotent, transaction-safe stock restoration for cancelled / rejected / expired seller orders.
     * Ensures:
     *  - Canonical lock ordering across checkout -> payment_tx -> orders -> reservations.
     *  - COMMITTED reservations are NEVER released unless the order is CANCELLED/REJECTED (never on expiry).
     *  - Claim + durable compensation intent commit atomically (no orphaned claims on crash).
     *  - Repeated or concurrent calls NEVER restore stock twice.
     */
    releaseOrderReservationsIdempotent(sellerOrderId: string, reason: string, options?: {
        allowedStatuses?: readonly ('RESERVED' | 'COMMITTED')[];
        requireExpired?: boolean;
        requireUnpaidPendingOrder?: boolean;
    }): Promise<number>;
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
        skippedOrders: number;
        compensatedCount: number;
        pendingCompensationCount: number;
    }>;
}
export declare const buyerOrderService: BuyerOrderService;
export {};
//# sourceMappingURL=BuyerOrderService.d.ts.map