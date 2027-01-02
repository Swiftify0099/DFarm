import { API_BASE_URL, apiClient } from '../../services/api-client';

export type BuyerStoreOwnershipType = 'DAIRY_MILK' | 'DAIRY_STORE' | 'DFARM_STORE';

export interface BuyerCatalogItem {
  id: string;
  ownershipType: BuyerStoreOwnershipType;
  sellerId: string;
  sellerName: string;
  sellerTypeLabel: 'Dairy Milk' | 'Dairy Store' | 'DFarm Central Store';
  sku: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  categorySlug?: string | null;
  categoryName: string | null;
  imageUrl: string | null;
  sellingPrice: number | null;
  unit: string;
  packSize: string | null;
  availableStockQuantity: number | null;
  availabilityStatus: 'AVAILABLE' | 'OUT_OF_STOCK' | 'UNAVAILABLE';
  isAvailable: boolean;
  isLowStock: boolean;
  isOutOfStock: boolean;
  milkCategory?: 'COW' | 'BUFFALO' | 'MIXED';
  pricingMode?: 'FLAT_PER_LITER' | 'QUALITY_FORMULA' | null;
  fulfillmentOwner: 'DAIRY' | 'DFARM';
  updatedAt: string | null;
}

export interface BuyerCategory {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl?: string | null;
  hasImage?: boolean;
  imageMimeType?: string | null;
  imageOriginalName?: string | null;
  sortOrder: number;
}

export interface BuyerHomeCatalog {
  dairy: {
    id: string;
    name: string;
    code: string | null;
    hasOwnShop: boolean;
    status: string;
    cartExpiryMinutes?: number | null;
  };
  banners: unknown[];
  categories: BuyerCategory[];
  dairyMilk: BuyerCatalogItem[];
  dairyStore: {
    enabled: boolean;
    categories: BuyerCategory[];
    products: BuyerCatalogItem[];
  };
  centralStore: {
    enabled: true;
    sellerName: 'DFarm Central Store';
    categories: BuyerCategory[];
    products: BuyerCatalogItem[];
    cartExpiryMinutes?: number | null;
  };
  deliveryNotice: string;
  fetchedAt: string;
}

export interface BuyerAddress {
  id: string;
  label: 'HOME' | 'WORK' | 'OTHER';
  customLabel: string | null;
  recipientName: string | null;
  houseBuilding: string;
  streetArea: string;
  landmark: string | null;
  city: string;
  state: string | null;
  pinCode: string;
  formattedAddress: string;
  latitude: number | null;
  longitude: number | null;
  coordSource: 'GPS' | 'PIN_ADJUST' | 'GEOCODE' | null;
  isDefault: boolean;
  deliveryEligibilityNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface BuyerAddressPayload {
  label?: 'HOME' | 'WORK' | 'OTHER';
  customLabel?: string | null;
  recipientName?: string | null;
  houseBuilding: string;
  streetArea: string;
  landmark?: string | null;
  city: string;
  state?: string | null;
  pinCode: string;
  latitude?: number | null;
  longitude?: number | null;
  coordSource?: 'GPS' | 'PIN_ADJUST' | 'GEOCODE' | null;
  isDefault?: boolean;
}

export interface BuyerCartRefreshResultItem {
  ownershipType: string;
  productId: string;
  found: boolean;
  item: BuyerCatalogItem | null;
  priceChanged: boolean;
  unavailableReason: string | null;
}

export interface BuyerNotification {
  id: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  createdAt: string | null;
}

export type BuyerOrderSellerType = 'DAIRY' | 'DFARM_STORE';
export type BuyerPaymentMethod = 'COD' | 'ONLINE';
export type BuyerSubscriptionFrequency = 'DAILY' | 'ALTERNATE_DAYS' | 'WEEKLY';

export interface BuyerDeliverySlot {
  code: string;
  label: string;
  startTime: string;
  endTime: string;
  isActive: boolean;
}

export interface BuyerCheckoutSellerQuote {
  sellerType: BuyerOrderSellerType;
  sellerId: string;
  sellerName: string;
  isDeliverable: boolean;
  undeliverableReason: string | null;
  codEligible: boolean;
  onlinePaymentEligible: boolean;
  availableSlots: BuyerDeliverySlot[];
  selectedSlotCode: string | null;
  subtotal: number;
  deliveryCharge: number;
  taxAmount: number;
  totalAmount: number;
  items: {
    sourceType: BuyerStoreOwnershipType;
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

export interface BuyerCheckoutQuote {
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
  sellerGroups: BuyerCheckoutSellerQuote[];
  grandSubtotal: number;
  grandDeliveryCharge: number;
  grandTaxAmount: number;
  grandTotal: number;
  quoteSignature: string;
  quotedAt: string;
}

export interface BuyerOrderItemRecord {
  id: string;
  sourceType: BuyerStoreOwnershipType;
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  packSize: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface BuyerOrderTimelineEvent {
  id: string;
  previousStatus: string | null;
  newStatus: string;
  actorType: string;
  actorRole: string | null;
  reason: string | null;
  createdAt: string | null;
}

export interface BuyerOrderRefundRecord {
  id: string;
  refundRef: string;
  amount: number;
  reason: string;
  status: string;
  createdAt: string | null;
}

export interface BuyerSellerOrderRecord {
  id: string;
  orderNumber: string;
  checkoutId: string;
  buyerMembershipId: string;
  sellerType: BuyerOrderSellerType;
  organizationId: string | null;
  sellerName: string;
  orderStatus: string;
  paymentMethod: BuyerPaymentMethod;
  paymentStatus: string;
  deliverySlotCode: string | null;
  deliverySlotLabel: string | null;
  deliveryAddress: Record<string, any> | null;
  buyerName: string | null;
  buyerPhone: string | null;
  subtotalAmount: number;
  deliveryCharge: number;
  taxAmount: number;
  totalAmount: number;
  codAmountDue: number;
  codCollectedAt: string | null;
  deliveryAssigneeName: string | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  deliveredAt: string | null;
  subscriptionId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  items: BuyerOrderItemRecord[];
  timeline: BuyerOrderTimelineEvent[];
  refunds: BuyerOrderRefundRecord[];
}

export interface BuyerCheckoutRecord {
  checkout: {
    id: string;
    checkoutRef: string;
    paymentMethod: BuyerPaymentMethod;
    paymentStatus: string;
    checkoutStatus: string;
    address: Record<string, any> | null;
    grandSubtotal: number;
    grandDeliveryCharge: number;
    grandTaxAmount: number;
    grandTotal: number;
    createdAt: string | null;
  };
  sellerOrders: BuyerSellerOrderRecord[];
  isDuplicate?: boolean;
}

export interface BuyerSubscriptionExecutionRecord {
  id: string;
  scheduledDate: string;
  executionStatus: 'ORDER_CREATED' | 'SKIPPED' | 'FAILED';
  sellerOrderId: string | null;
  failureReason: string | null;
  executedAt: string | null;
}

export interface BuyerSubscriptionRecord {
  id: string;
  subscriptionRef: string;
  sellerType: BuyerOrderSellerType;
  organizationId: string | null;
  sellerName: string;
  sourceType: BuyerStoreOwnershipType;
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  quantity: number;
  frequency: BuyerSubscriptionFrequency;
  deliverySlotCode: string | null;
  deliverySlotLabel: string | null;
  addressId: string;
  paymentMethod: string;
  status: 'ACTIVE' | 'PAUSED' | 'CANCELLED';
  startDate: string;
  nextRunDate: string;
  skippedDates: string[];
  createdAt: string | null;
  executions: BuyerSubscriptionExecutionRecord[];
}

export interface BuyerCheckoutItemPayload {
  ownershipType: BuyerStoreOwnershipType;
  productId: string;
  quantity: number;
  expectedUnitPrice?: number;
}

export function resolveBuyerImageUrl(signedPath?: string | null): string | null {
  if (!signedPath) return null;
  if (/^https?:\/\//i.test(signedPath)) return signedPath;
  const origin = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
  return `${origin}${signedPath.startsWith('/') ? '' : '/'}${signedPath}`;
}

export const buyerApi = {
  async getProfile() {
    const res = await apiClient.get('/buyer/me');
    return res.data?.data;
  },
  async getHomeCatalog(): Promise<BuyerHomeCatalog> {
    const res = await apiClient.get('/buyer/catalog/home');
    return res.data?.data;
  },
  async searchCatalog(params: {
    q?: string;
    store?: 'ALL' | 'DAIRY_MILK' | 'DAIRY_STORE' | 'DFARM_STORE';
    category?: string;
    milkCategory?: 'ALL' | 'COW' | 'BUFFALO' | 'MIXED';
  }): Promise<{
    items: BuyerCatalogItem[];
    total: number;
    dairyHasOwnShop: boolean;
    deliveryNotice: string;
  }> {
    const qs: Record<string, string> = {};
    if (params.q?.trim()) qs.q = params.q.trim();
    if (params.store && params.store !== 'ALL') qs.store = params.store;
    if (params.category && params.category !== 'ALL') qs.category = params.category;
    if (params.milkCategory && params.milkCategory !== 'ALL') qs.milkCategory = params.milkCategory;
    const res = await apiClient.get('/buyer/catalog/search', { params: qs });
    return res.data?.data;
  },
  async getProductDetail(
    ownershipType: BuyerStoreOwnershipType,
    productId: string
  ): Promise<BuyerCatalogItem> {
    const res = await apiClient.get(
      `/buyer/catalog/products/${encodeURIComponent(ownershipType)}/${encodeURIComponent(productId)}`
    );
    return res.data?.data;
  },
  async refreshCart(
    items: { ownershipType: BuyerStoreOwnershipType; productId: string; expectedUnitPrice?: number }[]
  ): Promise<{
    results: BuyerCartRefreshResultItem[];
    deliveryNotice: string;
    refreshedAt: string;
    sellerCartExpiryMinutes?: {
      DAIRY: number | null;
      DFARM_STORE: number | null;
    };
  }> {
    const res = await apiClient.post('/buyer/cart/refresh', { items });
    return res.data?.data;
  },
  async listAddresses(): Promise<BuyerAddress[]> {
    const res = await apiClient.get('/buyer/addresses');
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },
  async createAddress(payload: BuyerAddressPayload): Promise<BuyerAddress> {
    const res = await apiClient.post('/buyer/addresses', payload);
    return res.data?.data;
  },
  async updateAddress(addressId: string, payload: Partial<BuyerAddressPayload>): Promise<BuyerAddress> {
    const res = await apiClient.patch(`/buyer/addresses/${encodeURIComponent(addressId)}`, payload);
    return res.data?.data;
  },
  async deleteAddress(addressId: string): Promise<void> {
    await apiClient.delete(`/buyer/addresses/${encodeURIComponent(addressId)}`);
  },
  async selectAddress(addressId: string): Promise<BuyerAddress> {
    const res = await apiClient.post(`/buyer/addresses/${encodeURIComponent(addressId)}/select`);
    return res.data?.data;
  },
  async getNotifications(): Promise<{
    notifications: BuyerNotification[];
    unreadCount: number;
    supported: boolean;
  }> {
    const res = await apiClient.get('/buyer/notifications');
    return {
      notifications: Array.isArray(res.data?.data) ? res.data.data : [],
      unreadCount: Number(res.data?.unreadCount || 0),
      supported: Boolean(res.data?.supported),
    };
  },
  async markNotificationRead(notificationId: string): Promise<void> {
    await apiClient.post(`/buyer/notifications/${encodeURIComponent(notificationId)}/read`);
  },
  async getCheckoutQuote(payload: {
    addressId: string;
    items: BuyerCheckoutItemPayload[];
    selectedSlots?: Record<string, string>;
  }): Promise<BuyerCheckoutQuote> {
    const res = await apiClient.post('/buyer/checkout/quote', payload);
    return res.data?.data;
  },
  async placeCheckout(payload: {
    idempotencyKey: string;
    addressId: string;
    items: BuyerCheckoutItemPayload[];
    paymentMethod: BuyerPaymentMethod;
    selectedSlots?: Record<string, string>;
    confirmPriceChanges?: boolean;
  }): Promise<BuyerCheckoutRecord> {
    const res = await apiClient.post('/buyer/checkout/place', payload);
    return res.data?.data;
  },
  async listCheckouts(): Promise<BuyerCheckoutRecord[]> {
    const res = await apiClient.get('/buyer/checkouts');
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },
  async getCheckoutDetail(checkoutId: string): Promise<BuyerCheckoutRecord> {
    const res = await apiClient.get(`/buyer/checkouts/${encodeURIComponent(checkoutId)}`);
    return res.data?.data;
  },
  async getCheckoutByIdempotencyKey(idempotencyKey: string): Promise<BuyerCheckoutRecord | null> {
    const res = await apiClient.get(
      `/buyer/checkouts/by-idempotency/${encodeURIComponent(idempotencyKey)}`
    );
    return res.data?.data ?? null;
  },
  async getOrderDetail(orderId: string): Promise<BuyerSellerOrderRecord> {
    const res = await apiClient.get(`/buyer/orders/${encodeURIComponent(orderId)}`);
    return res.data?.data;
  },
  async cancelOrder(orderId: string, reason?: string): Promise<BuyerSellerOrderRecord> {
    const res = await apiClient.post(`/buyer/orders/${encodeURIComponent(orderId)}/cancel`, {
      reason,
    });
    return res.data?.data;
  },
  async listSubscriptions(): Promise<BuyerSubscriptionRecord[]> {
    const res = await apiClient.get('/buyer/subscriptions');
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },
  async createSubscription(payload: {
    sourceType: BuyerStoreOwnershipType;
    productId: string;
    quantity: number;
    frequency: BuyerSubscriptionFrequency;
    addressId: string;
    startDate: string;
    deliverySlotCode?: string | null;
  }): Promise<BuyerSubscriptionRecord> {
    const res = await apiClient.post('/buyer/subscriptions', payload);
    return res.data?.data;
  },
  async pauseSubscription(id: string): Promise<BuyerSubscriptionRecord> {
    const res = await apiClient.post(`/buyer/subscriptions/${encodeURIComponent(id)}/pause`);
    return res.data?.data;
  },
  async resumeSubscription(id: string): Promise<BuyerSubscriptionRecord> {
    const res = await apiClient.post(`/buyer/subscriptions/${encodeURIComponent(id)}/resume`);
    return res.data?.data;
  },
  async skipSubscriptionDate(id: string, date: string): Promise<BuyerSubscriptionRecord> {
    const res = await apiClient.post(`/buyer/subscriptions/${encodeURIComponent(id)}/skip`, {
      date,
    });
    return res.data?.data;
  },
  async cancelSubscription(id: string): Promise<BuyerSubscriptionRecord> {
    const res = await apiClient.post(`/buyer/subscriptions/${encodeURIComponent(id)}/cancel`);
    return res.data?.data;
  },
};
