import { create } from 'zustand';
import type {
  BuyerCatalogItem,
  BuyerCartRefreshResultItem,
  BuyerStoreOwnershipType,
} from './buyerApi';

export interface BuyerCartItem {
  key: string; // `${ownershipType}:${productId}`
  productId: string;
  ownershipType: BuyerStoreOwnershipType;
  sellerId: string;
  sellerName: string;
  sellerTypeLabel: 'Dairy Milk' | 'Dairy Store' | 'DFarm Central Store';
  sku: string;
  name: string;
  unit: string;
  packSize: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  maxStock: number | null;
  isAvailable: boolean;
  lastSyncedAt: string;
  changeNotice: string | null;
}

export interface BuyerSellerCartGroup {
  groupKey: string;
  ownershipType: BuyerStoreOwnershipType;
  sellerId: string;
  sellerName: string;
  sellerTypeLabel: 'Dairy Milk' | 'Dairy Store' | 'DFarm Central Store';
  items: BuyerCartItem[];
  subtotal: number;
}

export interface BuyerCartMutationOutcome {
  ok: boolean;
  reason?: 'UNAVAILABLE' | 'NO_PRICE' | 'MAX_STOCK_REACHED';
  message?: string;
}

function makeCartKey(ownershipType: string, productId: string): string {
  return `${String(ownershipType).toUpperCase()}:${String(productId).toLowerCase()}`;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function groupCartBySeller(items: readonly BuyerCartItem[]): BuyerSellerCartGroup[] {
  const groups = new Map<string, BuyerSellerCartGroup>();
  for (const item of items) {
    const groupKey = `${item.ownershipType}:${item.sellerId}`;
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        groupKey,
        ownershipType: item.ownershipType,
        sellerId: item.sellerId,
        sellerName: item.sellerName,
        sellerTypeLabel: item.sellerTypeLabel,
        items: [],
        subtotal: 0,
      };
      groups.set(groupKey, group);
    }
    group.items.push(item);
    group.subtotal = roundMoney(group.subtotal + item.unitPrice * item.quantity);
  }
  return Array.from(groups.values());
}

export function computeCartSubtotal(items: readonly BuyerCartItem[]): number {
  return roundMoney(items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0));
}

export function computeCartItemCount(items: readonly BuyerCartItem[]): number {
  return items.reduce((sum, i) => sum + i.quantity, 0);
}

const STORAGE_PREFIX = 'dfarm_buyer_cart_v1:';

function safePersistWeb(scopeKey: string, items: BuyerCartItem[], recentlyViewed: BuyerCatalogItem[]): void {
  try {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      localStorage.setItem(
        `${STORAGE_PREFIX}${scopeKey}`,
        JSON.stringify({ items, recentlyViewed })
      );
    }
  } catch {}
}

function safeLoadWeb(scopeKey: string): { items: BuyerCartItem[]; recentlyViewed: BuyerCatalogItem[] } | null {
  try {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${scopeKey}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return {
        items: Array.isArray(parsed?.items) ? parsed.items : [],
        recentlyViewed: Array.isArray(parsed?.recentlyViewed) ? parsed.recentlyViewed : [],
      };
    }
  } catch {}
  return null;
}

interface BuyerCartState {
  scopeKey: string;
  items: BuyerCartItem[];
  recentlyViewed: BuyerCatalogItem[];
  lastRefreshedAt: string | null;
  setScope: (dairyId: string | null | undefined, buyerId: string | null | undefined) => void;
  addItem: (product: BuyerCatalogItem, deltaQty?: number) => BuyerCartMutationOutcome;
  setQuantity: (key: string, quantity: number) => BuyerCartMutationOutcome;
  removeItem: (key: string) => void;
  clearCart: () => void;
  recordRecentlyViewed: (product: BuyerCatalogItem) => void;
  applyRefreshResults: (results: readonly BuyerCartRefreshResultItem[], refreshedAt: string) => {
    hasChanges: boolean;
    changedCount: number;
  };
}

export const useBuyerCartStore = create<BuyerCartState>((set, get) => ({
  scopeKey: 'default',
  items: [],
  recentlyViewed: [],
  lastRefreshedAt: null,

  setScope: (dairyId, buyerId) => {
    const nextScope = `${dairyId || 'none'}:${buyerId || 'anon'}`;
    if (get().scopeKey === nextScope) return;
    const loaded = safeLoadWeb(nextScope);
    set({
      scopeKey: nextScope,
      items: loaded?.items || [],
      recentlyViewed: loaded?.recentlyViewed || [],
      lastRefreshedAt: null,
    });
  },

  addItem: (product, deltaQty = 1) => {
    if (!product.isAvailable || product.isOutOfStock) {
      return {
        ok: false,
        reason: 'UNAVAILABLE',
        message: 'This product is currently out of stock or unavailable.',
      };
    }
    if (product.sellingPrice === null || !Number.isFinite(product.sellingPrice)) {
      return {
        ok: false,
        reason: 'NO_PRICE',
        message: 'Price is not currently available for this product.',
      };
    }

    const key = makeCartKey(product.ownershipType, product.id);
    const items = [...get().items];
    const idx = items.findIndex((i) => i.key === key);
    const addQty = Math.max(1, Math.floor(deltaQty));
    const maxStock =
      product.availableStockQuantity !== null && Number.isFinite(product.availableStockQuantity)
        ? product.availableStockQuantity
        : null;

    if (idx >= 0) {
      const current = items[idx]!;
      const nextQty = current.quantity + addQty;
      if (maxStock !== null && nextQty > maxStock) {
        return {
          ok: false,
          reason: 'MAX_STOCK_REACHED',
          message: `Only ${maxStock} ${product.unit} currently known in stock.`,
        };
      }
      items[idx] = {
        ...current,
        unitPrice: product.sellingPrice,
        quantity: nextQty,
        maxStock,
        isAvailable: true,
        imageUrl: product.imageUrl,
        changeNotice: null,
        lastSyncedAt: new Date().toISOString(),
      };
    } else {
      if (maxStock !== null && addQty > maxStock) {
        return {
          ok: false,
          reason: 'MAX_STOCK_REACHED',
          message: `Only ${maxStock} ${product.unit} currently known in stock.`,
        };
      }
      items.push({
        key,
        productId: product.id,
        ownershipType: product.ownershipType,
        sellerId: product.sellerId,
        sellerName: product.sellerName,
        sellerTypeLabel: product.sellerTypeLabel,
        sku: product.sku,
        name: product.name,
        unit: product.unit,
        packSize: product.packSize,
        imageUrl: product.imageUrl,
        unitPrice: product.sellingPrice,
        quantity: addQty,
        maxStock,
        isAvailable: true,
        lastSyncedAt: new Date().toISOString(),
        changeNotice: null,
      });
    }

    set({ items });
    safePersistWeb(get().scopeKey, items, get().recentlyViewed);
    return { ok: true };
  },

  setQuantity: (key, quantity) => {
    const cleanQty = Math.floor(quantity);
    if (cleanQty <= 0) {
      get().removeItem(key);
      return { ok: true };
    }
    const items = [...get().items];
    const idx = items.findIndex((i) => i.key === key);
    if (idx < 0) return { ok: false, reason: 'UNAVAILABLE' };
    const current = items[idx]!;
    if (current.maxStock !== null && cleanQty > current.maxStock) {
      return {
        ok: false,
        reason: 'MAX_STOCK_REACHED',
        message: `Maximum known stock is ${current.maxStock} ${current.unit}.`,
      };
    }
    items[idx] = { ...current, quantity: cleanQty, changeNotice: null };
    set({ items });
    safePersistWeb(get().scopeKey, items, get().recentlyViewed);
    return { ok: true };
  },

  removeItem: (key) => {
    const items = get().items.filter((i) => i.key !== key);
    set({ items });
    safePersistWeb(get().scopeKey, items, get().recentlyViewed);
  },

  clearCart: () => {
    set({ items: [] });
    safePersistWeb(get().scopeKey, [], get().recentlyViewed);
  },

  recordRecentlyViewed: (product) => {
    const key = makeCartKey(product.ownershipType, product.id);
    const rest = get().recentlyViewed.filter(
      (p) => makeCartKey(p.ownershipType, p.id) !== key
    );
    const next = [product, ...rest].slice(0, 10);
    set({ recentlyViewed: next });
    safePersistWeb(get().scopeKey, get().items, next);
  },

  applyRefreshResults: (results, refreshedAt) => {
    const byKey = new Map<string, BuyerCartRefreshResultItem>();
    for (const r of results) {
      byKey.set(makeCartKey(r.ownershipType, r.productId), r);
    }

    let changedCount = 0;
    const nextItems = get().items.map((existing) => {
      const r = byKey.get(existing.key);
      if (!r) return existing;
      if (!r.found || !r.item) {
        changedCount++;
        return {
          ...existing,
          isAvailable: false,
          maxStock: 0,
          changeNotice: r.unavailableReason || 'Product is no longer available.',
          lastSyncedAt: refreshedAt,
        };
      }
      const latest = r.item;
      const notices: string[] = [];
      let nextPrice = existing.unitPrice;
      if (r.priceChanged && latest.sellingPrice !== null) {
        notices.push(`Price updated: ₹${existing.unitPrice.toFixed(2)} → ₹${latest.sellingPrice.toFixed(2)}`);
        nextPrice = latest.sellingPrice;
      }
      const nextMax =
        latest.availableStockQuantity !== null ? latest.availableStockQuantity : existing.maxStock;
      let nextQty = existing.quantity;
      if (!latest.isAvailable) {
        notices.push(r.unavailableReason || 'Currently out of stock.');
      } else if (nextMax !== null && nextQty > nextMax) {
        nextQty = Math.max(1, Math.floor(nextMax));
        notices.push(`Quantity adjusted to available stock (${nextMax}).`);
      }
      if (notices.length > 0) changedCount++;
      return {
        ...existing,
        unitPrice: nextPrice,
        quantity: nextQty,
        maxStock: nextMax,
        isAvailable: latest.isAvailable,
        imageUrl: latest.imageUrl,
        changeNotice: notices.length > 0 ? notices.join(' · ') : null,
        lastSyncedAt: refreshedAt,
      };
    });

    set({ items: nextItems, lastRefreshedAt: refreshedAt });
    safePersistWeb(get().scopeKey, nextItems, get().recentlyViewed);
    return { hasChanges: changedCount > 0, changedCount };
  },
}));
