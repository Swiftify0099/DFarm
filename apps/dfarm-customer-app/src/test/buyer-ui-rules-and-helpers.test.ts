import {
  BUYER_PERMISSION_KEYS,
} from '../features/auth/unified/permissions';
import {
  canAccessRouteGroup,
  evaluateRouteAccess,
  resolveInitialAuthDestination,
} from '../features/auth/unified/routeGuard';
import type { BuyerCatalogItem } from '../features/buyer/buyerApi';
import {
  computeCartItemCount,
  computeCartSubtotal,
  groupCartBySeller,
  useBuyerCartStore,
} from '../features/buyer/buyerCartStore';
import { useBuyerFavoritesStore } from '../features/buyer/buyerFavoritesStore';
import {
  countOrderItems,
  formatOrderDate,
  formatOrderStatusLabel,
  formatPackUnit,
  formatRupees,
  getAddressDisplayTitle,
  getAddressShortTag,
  getStockBadgeInfo,
  hasRealTrackingData,
  matchesOrderFilter,
  splitSearchItemsBySeller,
} from '../features/buyer/buyerFormat';

const makeProduct = (overrides: Partial<BuyerCatalogItem>): BuyerCatalogItem => ({
  id: 'p-1',
  ownershipType: 'DAIRY_MILK',
  sellerId: 'dairy-1',
  sellerName: 'Shree Krishna Dairy',
  sellerTypeLabel: 'Dairy Milk',
  sku: 'SKU-1',
  name: 'Cow Milk',
  description: null,
  categoryId: null,
  categoryName: 'Fresh Milk',
  imageUrl: null,
  sellingPrice: 58,
  unit: 'LITRE',
  packSize: '1 L',
  availableStockQuantity: 20,
  availabilityStatus: 'AVAILABLE',
  isAvailable: true,
  isLowStock: false,
  isOutOfStock: false,
  fulfillmentOwner: 'DAIRY',
  updatedAt: null,
  ...overrides,
});

describe('Buyer UI Business Rules, Formatting, Filters & Navigation Regression', () => {
  beforeEach(() => {
    useBuyerCartStore.setState({
      scopeKey: 'ui-test',
      items: [],
      recentlyViewed: [],
      lastRefreshedAt: null,
    });
    useBuyerFavoritesStore.setState({ keys: {} });
  });

  it('keeps Dairy Milk available and separates Dairy Store vs DFarm Central Store', () => {
    const cowMilk = makeProduct({ id: 'milk-cow', name: 'Cow Milk', ownershipType: 'DAIRY_MILK' });
    const buffaloMilk = makeProduct({ id: 'milk-buffalo', name: 'Buffalo Milk', ownershipType: 'DAIRY_MILK', sellingPrice: 62 });
    const curd = makeProduct({ id: 'curd-1', name: 'Curd', ownershipType: 'DAIRY_STORE', sellerTypeLabel: 'Dairy Store', sellingPrice: 40 });
    const cheese = makeProduct({
      id: 'cheese-1',
      name: 'Cheese',
      ownershipType: 'DFARM_STORE',
      sellerId: 'DFARM_CENTRAL_STORE',
      sellerName: 'DFarm Central Store',
      sellerTypeLabel: 'DFarm Central Store',
      fulfillmentOwner: 'DFARM',
      sellingPrice: 180,
    });

    // When hasOwnShop=false, Dairy Store array is empty, yet Milk & Central Store remain separated and visible
    const splitWithoutShop = splitSearchItemsBySeller([cowMilk, buffaloMilk, cheese]);
    expect(splitWithoutShop.dairyMilk.map((x) => x.id)).toEqual(['milk-cow', 'milk-buffalo']);
    expect(splitWithoutShop.dairyStore).toEqual([]);
    expect(splitWithoutShop.centralStore.map((x) => x.id)).toEqual(['cheese-1']);

    // When hasOwnShop=true, Dairy Store is strictly separated from Milk and Central Store
    const splitWithShop = splitSearchItemsBySeller([cowMilk, curd, cheese]);
    expect(splitWithShop.dairyMilk.length).toBe(1);
    expect(splitWithShop.dairyStore.length).toBe(1);
    expect(splitWithShop.centralStore.length).toBe(1);
  });

  it('formats rupees, pack sizes, stock badges, and address tags cleanly', () => {
    expect(formatRupees(58)).toBe('₹58');
    expect(formatRupees(58.5)).toBe('₹58.50');
    expect(formatRupees(null)).toBe('Rate N/A');

    expect(formatPackUnit('1 L', 'LITRE')).toBe('1 Ltr');
    expect(formatPackUnit('500 g', 'GRAM')).toBe('500 g');
    expect(formatPackUnit(null, 'LITRE')).toBe('1 Ltr');

    expect(getStockBadgeInfo({ isAvailable: true, isLowStock: false, availabilityStatus: 'AVAILABLE' })).toEqual({
      label: 'In Stock',
      tone: 'inStock',
    });
    expect(getStockBadgeInfo({ isAvailable: true, isLowStock: true, availabilityStatus: 'AVAILABLE' })).toEqual({
      label: 'Low Stock',
      tone: 'lowStock',
    });
    expect(getStockBadgeInfo({ isAvailable: false, isLowStock: false, availabilityStatus: 'OUT_OF_STOCK' })).toEqual({
      label: 'Out of Stock',
      tone: 'outOfStock',
    });

    expect(getAddressDisplayTitle('HOME', null, true)).toBe('Current Address');
    expect(getAddressDisplayTitle('WORK', null, false)).toBe('Office');
    expect(getAddressDisplayTitle('OTHER', 'Shop', false)).toBe('Shop');
    expect(getAddressShortTag('HOME', null)).toBe('Home');
    expect(getAddressShortTag('WORK', null)).toBe('Office');
  });

  it('filters orders accurately and gates Track Order strictly on real tracking data', () => {
    expect(matchesOrderFilter('PLACED', 'ALL')).toBe(true);
    expect(matchesOrderFilter('OUT_FOR_DELIVERY', 'ONGOING')).toBe(true);
    expect(matchesOrderFilter('PREPARING', 'ONGOING')).toBe(true);
    expect(matchesOrderFilter('DELIVERED', 'ONGOING')).toBe(false);
    expect(matchesOrderFilter('DELIVERED', 'DELIVERED')).toBe(true);
    expect(matchesOrderFilter('CANCELLED', 'CANCELLED')).toBe(true);
    expect(matchesOrderFilter('REJECTED', 'CANCELLED')).toBe(true);

    expect(formatOrderStatusLabel('OUT_FOR_DELIVERY')).toBe('Out for Delivery');
    expect(formatOrderDate('2026-12-26T06:00:00.000Z')).toContain('2026');

    expect(
      hasRealTrackingData({
        orderStatus: 'OUT_FOR_DELIVERY',
        deliveryAssigneeName: null,
        timeline: [],
      })
    ).toBe(false);

    expect(
      hasRealTrackingData({
        orderStatus: 'OUT_FOR_DELIVERY',
        deliveryAssigneeName: 'Ramesh',
        timeline: [],
      })
    ).toBe(true);

    expect(
      hasRealTrackingData({
        orderStatus: 'DELIVERED',
        deliveryAssigneeName: 'Ramesh',
        timeline: [{ id: '1', previousStatus: null, newStatus: 'DELIVERED', actorType: 'STAFF', actorRole: 'DAIRY_ADMIN', reason: null, createdAt: null }],
      })
    ).toBe(false);

    expect(
      countOrderItems({
        items: [
          { id: '1', sourceType: 'DAIRY_MILK', productId: 'm1', sku: 'M1', productName: 'Cow Milk', unit: 'LITRE', packSize: '1 L', quantity: 2, unitPrice: 58, lineTotal: 116 },
          { id: '2', sourceType: 'DFARM_STORE', productId: 'c1', sku: 'C1', productName: 'Cheese', unit: 'PACK', packSize: '200 g', quantity: 1, unitPrice: 180, lineTotal: 180 },
        ],
      })
    ).toBe(3);
  });

  it('supports mixed-seller cart quantity update, item removal, and favorites toggle', () => {
    const store = useBuyerCartStore.getState();
    const cow = makeProduct({ id: 'cow-1', sellingPrice: 58 });
    const paneer = makeProduct({ id: 'pan-1', name: 'Paneer', ownershipType: 'DAIRY_STORE', sellerTypeLabel: 'Dairy Store', sellingPrice: 75 });
    const cheese = makeProduct({
      id: 'chz-1',
      name: 'Cheese',
      ownershipType: 'DFARM_STORE',
      sellerId: 'DFARM_CENTRAL_STORE',
      sellerName: 'DFarm Central Store',
      sellerTypeLabel: 'DFarm Central Store',
      sellingPrice: 180,
    });

    store.addItem(cow, 1);
    store.addItem(paneer, 1);
    store.addItem(cheese, 1);

    expect(computeCartSubtotal(useBuyerCartStore.getState().items)).toBe(313);
    expect(computeCartItemCount(useBuyerCartStore.getState().items)).toBe(3);
    expect(groupCartBySeller(useBuyerCartStore.getState().items).length).toBe(3);

    store.setQuantity('DAIRY_MILK:cow-1', 2);
    expect(computeCartSubtotal(useBuyerCartStore.getState().items)).toBe(371);

    store.removeItem('DAIRY_STORE:pan-1');
    expect(computeCartItemCount(useBuyerCartStore.getState().items)).toBe(3);
    expect(computeCartSubtotal(useBuyerCartStore.getState().items)).toBe(296);

    const fav = useBuyerFavoritesStore.getState();
    expect(fav.isFavorite('DAIRY_STORE:curd-1')).toBe(false);
    fav.toggleFavorite('DAIRY_STORE:curd-1');
    expect(useBuyerFavoritesStore.getState().isFavorite('DAIRY_STORE:curd-1')).toBe(true);
    fav.toggleFavorite('DAIRY_STORE:curd-1');
    expect(useBuyerFavoritesStore.getState().isFavorite('DAIRY_STORE:curd-1')).toBe(false);
  });

  it('preserves strict Buyer, Farmer, and Staff navigation boundaries', () => {
    const buyer = {
      token: 'tb',
      actorType: 'CUSTOMER',
      role: 'MILK_BUYER',
      status: 'ACTIVE',
      permissions: [...BUYER_PERMISSION_KEYS],
    };
    const farmer = {
      token: 'tf',
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
      status: 'APPROVED',
      permissions: ['collections:read', 'ledger:read'],
    };
    const staff = {
      token: 'ts',
      actorType: 'STAFF',
      role: 'COLLECTION_OPERATOR',
      status: 'ACTIVE',
      permissions: ['collections:intake'],
    };

    expect(resolveInitialAuthDestination(buyer)).toBe('/(buyer)');
    expect(resolveInitialAuthDestination(farmer)).toBe('/(main)');
    expect(resolveInitialAuthDestination(staff)).toBe('/(staff)');

    expect(canAccessRouteGroup(buyer, '(buyer)')).toBe(true);
    expect(canAccessRouteGroup(buyer, '(main)')).toBe(false);
    expect(canAccessRouteGroup(buyer, '(staff)')).toBe(false);
    expect(evaluateRouteAccess(buyer, '/(buyer)/addresses').allowed).toBe(true);
    expect(evaluateRouteAccess(buyer, '/(buyer)/checkout').allowed).toBe(true);
    expect(evaluateRouteAccess(farmer, '/(buyer)').allowed).toBe(false);
    expect(evaluateRouteAccess(staff, '/(buyer)').allowed).toBe(false);
  });
});
