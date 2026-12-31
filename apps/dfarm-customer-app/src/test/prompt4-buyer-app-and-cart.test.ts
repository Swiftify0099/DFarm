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

import { BUYER_PERMISSION_KEYS } from '../features/auth/unified/permissions';
import { canAccessRouteGroup, evaluateRouteAccess } from '../features/auth/unified/routeGuard';
import {
  computeCartItemCount,
  computeCartSubtotal,
  groupCartBySeller,
  useBuyerCartStore,
} from '../features/buyer/buyerCartStore';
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
    useBuyerCartStore.setState({ scopeKey: 'test', items: [], recentlyViewed: [], lastRefreshedAt: null });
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
});
