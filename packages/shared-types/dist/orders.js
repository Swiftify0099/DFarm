// ==============================================================================
// DFARM - MILK BUYER MODULE (PROMPT 5)
// ORDERS, MULTI-SELLER CHECKOUT, PAYMENTS, COVERAGE, SLOTS & SUBSCRIPTIONS
// ==============================================================================
export const BUYER_ORDER_SELLER_TYPES = ['DAIRY', 'DFARM_STORE'];
export const BUYER_ORDER_STATUSES = [
    'PENDING_PAYMENT',
    'PLACED',
    'ACCEPTED',
    'PREPARING',
    'READY_FOR_DISPATCH',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
    'CANCELLED',
    'REJECTED',
];
export const BUYER_CHECKOUT_STATUSES = [
    'PENDING_PAYMENT',
    'PLACED',
    'PARTIALLY_CANCELLED',
    'CANCELLED',
    'COMPLETED',
    'PAYMENT_FAILED',
];
export const BUYER_PAYMENT_METHODS = ['COD', 'ONLINE'];
export const BUYER_PAYMENT_STATUSES = [
    'PENDING',
    'COD_PENDING',
    'COD_COLLECTED',
    'AUTHORIZED',
    'PAID',
    'FAILED',
    'REFUND_PENDING',
    'PARTIALLY_REFUNDED',
    'REFUNDED',
];
export const BUYER_REFUND_STATUSES = ['INITIATED', 'PROCESSING', 'FAILED', 'COMPLETED'];
export const BUYER_SUBSCRIPTION_FREQUENCIES = ['DAILY', 'ALTERNATE_DAYS', 'WEEKLY'];
export const BUYER_SUBSCRIPTION_STATUSES = ['ACTIVE', 'PAUSED', 'CANCELLED'];
/**
 * Authoritative server-side order state transition allow-list.
 * Prevents arbitrary state jumps across both Dairy and DFarm Central Store fulfilment.
 */
export const ALLOWED_ORDER_STATUS_TRANSITIONS = {
    PENDING_PAYMENT: ['PLACED', 'CANCELLED'],
    PLACED: ['ACCEPTED', 'REJECTED', 'CANCELLED'],
    ACCEPTED: ['PREPARING', 'CANCELLED'],
    PREPARING: ['READY_FOR_DISPATCH', 'CANCELLED'],
    READY_FOR_DISPATCH: ['OUT_FOR_DELIVERY'],
    OUT_FOR_DELIVERY: ['DELIVERED'],
    DELIVERED: [],
    CANCELLED: [],
    REJECTED: [],
};
//# sourceMappingURL=orders.js.map