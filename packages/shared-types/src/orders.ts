// ==============================================================================
// DFARM - MILK BUYER MODULE (PROMPT 5)
// ORDERS, MULTI-SELLER CHECKOUT, PAYMENTS, COVERAGE, SLOTS & SUBSCRIPTIONS
// ==============================================================================

export const BUYER_ORDER_SELLER_TYPES = ['DAIRY', 'DFARM_STORE'] as const;
export type BuyerOrderSellerType = (typeof BUYER_ORDER_SELLER_TYPES)[number];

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
] as const;
export type BuyerOrderStatus = (typeof BUYER_ORDER_STATUSES)[number];

export const BUYER_CHECKOUT_STATUSES = [
  'PENDING_PAYMENT',
  'PLACED',
  'PARTIALLY_CANCELLED',
  'CANCELLED',
  'COMPLETED',
  'PAYMENT_FAILED',
] as const;
export type BuyerCheckoutStatus = (typeof BUYER_CHECKOUT_STATUSES)[number];

export const BUYER_PAYMENT_METHODS = ['COD', 'ONLINE'] as const;
export type BuyerPaymentMethod = (typeof BUYER_PAYMENT_METHODS)[number];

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
] as const;
export type BuyerPaymentStatus = (typeof BUYER_PAYMENT_STATUSES)[number];

export const BUYER_REFUND_STATUSES = ['INITIATED', 'PROCESSING', 'FAILED', 'COMPLETED'] as const;
export type BuyerRefundStatus = (typeof BUYER_REFUND_STATUSES)[number];

export const BUYER_SUBSCRIPTION_FREQUENCIES = ['DAILY', 'ALTERNATE_DAYS', 'WEEKLY'] as const;
export type BuyerSubscriptionFrequency = (typeof BUYER_SUBSCRIPTION_FREQUENCIES)[number];

export const BUYER_SUBSCRIPTION_STATUSES = ['ACTIVE', 'PAUSED', 'CANCELLED'] as const;
export type BuyerSubscriptionStatus = (typeof BUYER_SUBSCRIPTION_STATUSES)[number];

/**
 * Authoritative server-side order state transition allow-list.
 * Prevents arbitrary state jumps across both Dairy and DFarm Central Store fulfilment.
 */
export const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<BuyerOrderStatus, readonly BuyerOrderStatus[]> = {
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
