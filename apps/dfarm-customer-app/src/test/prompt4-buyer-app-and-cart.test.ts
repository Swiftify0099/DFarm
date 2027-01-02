jest.mock('react-native', () => ({
  Platform: { OS: 'android', Version: '35', select: (obj: any) => obj?.android ?? obj?.default },
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} } },
}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

const mockNativeFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { document: 'file:///mock-docs/' },
  File: class MockFile {
    private key: string;
    constructor(...parts: string[]) {
      this.key = parts.join('/');
    }
    get exists() {
      return mockNativeFiles.has(this.key);
    }
    create() {
      if (!mockNativeFiles.has(this.key)) mockNativeFiles.set(this.key, '');
    }
    textSync() {
      return mockNativeFiles.get(this.key) ?? '';
    }
    writeSync(content: string) {
      mockNativeFiles.set(this.key, content);
    }
  },
}));

import { BUYER_PERMISSION_KEYS } from '../features/auth/unified/permissions';
import { canAccessRouteGroup, evaluateRouteAccess } from '../features/auth/unified/routeGuard';
import {
  computeCartItemCount,
  computeCartSubtotal,
  groupCartBySeller,
  pruneExpiredCartItems,
  useBuyerCartStore,
} from '../features/buyer/buyerCartStore';
import {
  ONGOING_ORDER_STATUSES,
  formatOrderStatusLabel,
  hasRealTrackingData,
  matchesOrderFilter,
} from '../features/buyer/buyerFormat';
import type { BuyerCatalogItem } from '../features/buyer/buyerApi';
import { BUYER_MEDIA, getBuyerCategoryImageSource } from '../features/buyer/buyerMedia';
import { getTranslationDictionaries } from '../features/i18n/useCustomerLanguage';

const COW_MILK: BuyerCatalogItem = {
  id: 'milk-cow',
  ownershipType: 'DAIRY_MILK',
  sellerId: 'dairy-a',
  sellerName: 'Shree Dairy',
  sellerTypeLabel: 'Dairy Milk',
  sku: 'MILK-COW',
  name: 'Cow Milk',
  description: null,
  categoryId: null,
  categoryName: 'Fresh Milk',
  imageUrl: null,
  sellingPrice: 56,
  unit: 'LITRE',
  packSize: '1 L',
  availableStockQuantity: 10,
  availabilityStatus: 'AVAILABLE',
  isAvailable: true,
  isLowStock: false,
  isOutOfStock: false,
  milkCategory: 'COW',
  fulfillmentOwner: 'DAIRY',
  updatedAt: null,
};

const PANEER: BuyerCatalogItem = {
  id: 'paneer-1',
  ownershipType: 'DAIRY_STORE',
  sellerId: 'dairy-a',
  sellerName: 'Shree Dairy',
  sellerTypeLabel: 'Dairy Store',
  sku: 'PAN-200',
  name: 'Fresh Paneer',
  description: null,
  categoryId: 'cat-1',
  categoryName: 'Paneer & Cheese',
  imageUrl: null,
  sellingPrice: 95,
  unit: 'PACK',
  packSize: '200 g',
  availableStockQuantity: 2,
  availabilityStatus: 'AVAILABLE',
  isAvailable: true,
  isLowStock: true,
  isOutOfStock: false,
  fulfillmentOwner: 'DAIRY',
  updatedAt: null,
};

const CENTRAL_GHEE: BuyerCatalogItem = {
  id: 'ghee-1',
  ownershipType: 'DFARM_STORE',
  sellerId: 'DFARM_CENTRAL_STORE',
  sellerName: 'DFarm Central Store',
  sellerTypeLabel: 'DFarm Central Store',
  sku: 'C-GHEE',
  name: 'DFarm Pure Ghee',
  description: null,
  categoryId: 'cat-2',
  categoryName: 'Ghee & Butter',
  imageUrl: null,
  sellingPrice: 640,
  unit: 'JAR',
  packSize: '500 ml',
  availableStockQuantity: 5,
  availabilityStatus: 'AVAILABLE',
  isAvailable: true,
  isLowStock: false,
  isOutOfStock: false,
  fulfillmentOwner: 'DFARM',
  updatedAt: null,
};

describe('Prompt 4: Buyer App Routing, Mixed-Seller Cart & Localization', () => {
  beforeEach(() => {
    mockNativeFiles.clear();
    useBuyerCartStore.setState({
      scopeKey: 'test',
      isHydrated: false,
      items: [],
      recentlyViewed: [],
      sellerCartExpiryMinutes: { DAIRY: null, DFARM_STORE: null },
      lastRefreshedAt: null,
      expiredNotice: null,
    });
  });

  it('allows MILK_BUYER across all (buyer) sub-routes and blocks cross-actor leakage', () => {
    const buyer = {
      token: 'tok-buyer',
      actorType: 'CUSTOMER',
      role: 'MILK_BUYER',
      status: 'ACTIVE',
      permissions: [...BUYER_PERMISSION_KEYS],
    };

    for (const route of [
      '/(buyer)',
      '/(buyer)/explore',
      '/(buyer)/cart',
      '/(buyer)/orders',
      '/(buyer)/profile',
      '/(buyer)/addresses',
      '/(buyer)/checkout',
      '/(buyer)/notifications',
      '/(buyer)/subscriptions',
      '/(buyer)/product/DAIRY_STORE/123',
    ]) {
      expect(evaluateRouteAccess(buyer, route).allowed).toBe(true);
    }

    expect(canAccessRouteGroup(buyer, '(main)')).toBe(false);
    expect(canAccessRouteGroup(buyer, '(staff)')).toBe(false);

    for (const other of [
      { token: 't1', actorType: 'CUSTOMER', role: 'FARMER_CUSTOMER', status: 'APPROVED', permissions: ['collections:read'] },
      { token: 't2', actorType: 'STAFF', role: 'DAIRY_ADMIN', status: 'ACTIVE', permissions: ['dairy_store:manage'] },
      { token: 't3', actorType: 'STAFF', role: 'SUPER_ADMIN', status: 'ACTIVE', permissions: ['platform:admin'] },
    ]) {
      expect(canAccessRouteGroup(other, '(buyer)')).toBe(false);
    }
  });

  it('groups mixed-seller cart by seller, enforces stock limits, refreshes prices & isolates scopes', () => {
    const store = useBuyerCartStore.getState();
    store.setScope('dairy-a', 'buyer-1');

    expect(store.addItem(COW_MILK, 2).ok).toBe(true);
    expect(store.addItem(PANEER, 2).ok).toBe(true);
    expect(store.addItem(PANEER, 1).reason).toBe('MAX_STOCK_REACHED');
    expect(store.addItem(CENTRAL_GHEE, 1).ok).toBe(true);
    expect(store.addItem({ ...PANEER, id: 'oos', isAvailable: false, isOutOfStock: true }).reason).toBe('UNAVAILABLE');

    const items = useBuyerCartStore.getState().items;
    expect(computeCartItemCount(items)).toBe(5);
    expect(computeCartSubtotal(items)).toBe(56 * 2 + 95 * 2 + 640);

    const groups = groupCartBySeller(items);
    expect(groups.length).toBe(3);
    expect(groups.map((g) => g.ownershipType)).toEqual(['DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE']);

    // Read-only refresh updates price & flags unavailable without creating orders
    const refreshed = useBuyerCartStore.getState().applyRefreshResults(
      [
        {
          ownershipType: 'DAIRY_STORE',
          productId: 'paneer-1',
          found: true,
          item: { ...PANEER, sellingPrice: 110, availableStockQuantity: 1 },
          priceChanged: true,
          unavailableReason: null,
        },
      ],
      '2026-12-30T18:00:00.000Z'
    );
    expect(refreshed.hasChanges).toBe(true);
    const updatedPaneer = useBuyerCartStore.getState().items.find((i) => i.productId === 'paneer-1');
    expect(updatedPaneer?.unitPrice).toBe(110);
    expect(updatedPaneer?.quantity).toBe(1);
    expect(updatedPaneer?.changeNotice).toContain('Price updated');

    // Recently viewed deduplicates
    store.recordRecentlyViewed(COW_MILK);
    store.recordRecentlyViewed(PANEER);
    store.recordRecentlyViewed(COW_MILK);
    expect(useBuyerCartStore.getState().recentlyViewed.map((p) => p.id)).toEqual(['milk-cow', 'paneer-1']);

    // Scope isolation between dairies
    store.setScope('dairy-b', 'buyer-1');
    expect(useBuyerCartStore.getState().items.length).toBe(0);
  });

  it('provides EN/MR/KN localization keys for Buyer tabs', () => {
    const dicts = getTranslationDictionaries();
    for (const k of [
      'buyerTabHome',
      'buyerTabExplore',
      'buyerTabCart',
      'buyerTabOrders',
      'buyerTabProfile',
    ] as const) {
      expect(dicts[k].en.trim().length).toBeGreaterThan(0);
      expect(dicts[k].mr.trim().length).toBeGreaterThan(0);
      expect(dicts[k].kn.trim().length).toBeGreaterThan(0);
    }
  });

  it('resolves Super Admin category image URLs for Shop by Category and falls back gracefully', () => {
    const remote = getBuyerCategoryImageSource({
      slug: 'festival-mithai',
      name: 'Festival Mithai',
      imageUrl: '/api/v1/platform/central-store/category-images/cat-1?token=sig123',
    });
    expect(remote).toEqual({
      uri: expect.stringContaining('/api/v1/platform/central-store/category-images/cat-1?token=sig123'),
    });

    expect(getBuyerCategoryImageSource({ slug: 'curd-yogurt', name: 'Curd & Yogurt', imageUrl: null })).toBe(
      BUYER_MEDIA.curd
    );
    expect(getBuyerCategoryImageSource({ slug: 'paneer-cheese', name: 'Paneer & Cheese', imageUrl: null })).toBe(
      BUYER_MEDIA.paneer
    );
    expect(getBuyerCategoryImageSource({ slug: 'ghee-butter', name: 'Ghee & Butter', imageUrl: null })).toBe(
      BUYER_MEDIA.ghee
    );
    expect(getBuyerCategoryImageSource({ slug: 'fresh-dairy-products', name: 'Fresh Dairy Products', imageUrl: null })).toBe(
      BUYER_MEDIA.catDairy
    );
    expect(getBuyerCategoryImageSource({ slug: 'other-dairy-products', name: 'Other Dairy Products', imageUrl: null })).toBe(
      BUYER_MEDIA.catOthers
    );
  });

  it('persists cart across simulated Expo native reload, preserves addedAt, auto-syncs prices, and expires per seller', () => {
    const store = useBuyerCartStore.getState();
    store.setScope('dairy-persist', 'buyer-9');

    expect(store.addItem(COW_MILK, 1).ok).toBe(true);
    expect(store.addItem(CENTRAL_GHEE, 1).ok).toBe(true);

    const originalMilkAddedAt = useBuyerCartStore
      .getState()
      .items.find((i) => i.productId === 'milk-cow')!.addedAt;

    // Incrementing quantity preserves addedAt
    expect(useBuyerCartStore.getState().addItem(COW_MILK, 1).ok).toBe(true);
    expect(
      useBuyerCartStore.getState().items.find((i) => i.productId === 'milk-cow')!.addedAt
    ).toBe(originalMilkAddedAt);

    // Save seller-scoped TTL: Dairy = 10 min, Central Store = disabled (null)
    useBuyerCartStore.getState().setSellerCartExpiry({ DAIRY: 10, DFARM_STORE: null });

    // Simulate Expo native reload (in-memory store reset, disk file retained)
    useBuyerCartStore.setState({
      scopeKey: 'default',
      isHydrated: false,
      items: [],
      recentlyViewed: [],
      sellerCartExpiryMinutes: { DAIRY: null, DFARM_STORE: null },
      lastRefreshedAt: null,
      expiredNotice: null,
    });
    useBuyerCartStore.getState().setScope('dairy-persist', 'buyer-9');

    expect(useBuyerCartStore.getState().isHydrated).toBe(true);
    expect(useBuyerCartStore.getState().items.length).toBe(2);
    expect(useBuyerCartStore.getState().sellerCartExpiryMinutes).toEqual({
      DAIRY: 10,
      DFARM_STORE: null,
    });

    // Price auto-sync updates unit price even if priceChanged flag wasn't explicitly set
    const refreshOutcome = useBuyerCartStore.getState().applyRefreshResults(
      [
        {
          ownershipType: 'DAIRY_MILK',
          productId: 'milk-cow',
          found: true,
          item: { ...COW_MILK, sellingPrice: 62 },
          priceChanged: false,
          unavailableReason: null,
        },
      ],
      new Date().toISOString()
    );
    expect(refreshOutcome.changedCount).toBe(1);
    const syncedMilk = useBuyerCartStore
      .getState()
      .items.find((i) => i.productId === 'milk-cow')!;
    expect(syncedMilk.unitPrice).toBe(62);
    expect(syncedMilk.addedAt).toBe(originalMilkAddedAt);

    // Backdate items by 15 minutes: Dairy item (10 min TTL) expires; Central item (null TTL) stays
    const fifteenMinAgo = new Date(Date.now() - 15 * 60_000).toISOString();
    useBuyerCartStore.setState({
      items: useBuyerCartStore.getState().items.map((i) => ({ ...i, addedAt: fifteenMinAgo })),
    });
    const pureCheck = pruneExpiredCartItems(useBuyerCartStore.getState().items, {
      DAIRY: 10,
      DFARM_STORE: null,
    });
    expect(pureCheck.removed.map((i) => i.productId)).toEqual(['milk-cow']);
    expect(pureCheck.kept.map((i) => i.productId)).toEqual(['ghee-1']);

    expect(useBuyerCartStore.getState().pruneExpiredItems()).toBe(1);
    expect(useBuyerCartStore.getState().items.map((i) => i.productId)).toEqual(['ghee-1']);
    expect(useBuyerCartStore.getState().expiredNotice).toContain('Shree Dairy');

    // Quote price sync helper keeps cart synced with checkout quote
    expect(
      useBuyerCartStore.getState().syncPricesFromQuote([
        {
          sellerType: 'DFARM_STORE',
          sellerId: 'DFARM_CENTRAL_STORE',
          sellerName: 'DFarm Central Store',
          isDeliverable: true,
          undeliverableReason: null,
          codEligible: true,
          onlinePaymentEligible: false,
          availableSlots: [],
          selectedSlotCode: null,
          subtotal: 680,
          deliveryCharge: 0,
          taxAmount: 0,
          totalAmount: 680,
          items: [
            {
              sourceType: 'DFARM_STORE',
              productId: 'ghee-1',
              sku: 'C-GHEE',
              name: 'DFarm Pure Ghee',
              unit: 'JAR',
              packSize: '500 ml',
              quantity: 1,
              unitPrice: 680,
              expectedUnitPrice: 640,
              priceChanged: true,
              lineTotal: 680,
              availableStock: 5,
              isAvailable: true,
              issue: null,
            },
          ],
        },
      ])
    ).toBe(1);
    expect(useBuyerCartStore.getState().items[0]?.unitPrice).toBe(680);
  });

  it('includes READY_FOR_DISPATCH in ongoing orders and tracking visibility', () => {
    expect(ONGOING_ORDER_STATUSES.has('READY_FOR_DISPATCH')).toBe(true);
    expect(matchesOrderFilter('READY_FOR_DISPATCH', 'ONGOING')).toBe(true);
    expect(formatOrderStatusLabel('READY_FOR_DISPATCH')).toBe('Ready for Dispatch');
    expect(
      hasRealTrackingData({
        orderStatus: 'READY_FOR_DISPATCH',
        deliveryAssigneeName: null,
        timeline: [{ id: 't1', previousStatus: 'PREPARING', newStatus: 'READY_FOR_DISPATCH', actorType: 'STAFF', actorRole: 'SUPER_ADMIN', reason: null, createdAt: null }],
      })
    ).toBe(true);
  });
});
