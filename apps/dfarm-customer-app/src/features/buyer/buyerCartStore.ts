import { create } from 'zustand';
import type {
  BuyerCatalogItem,
  BuyerCartRefreshResultItem,
  BuyerCheckoutSellerQuote,
  BuyerStoreOwnershipType,
} from './buyerApi';

export type SellerExpiryScope = 'DAIRY' | 'DFARM_STORE';

export interface SellerCartExpiryMap {
  DAIRY: number | null;
  DFARM_STORE: number | null;
}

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
  addedAt: string;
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

interface PersistedCartPayload {
  items: BuyerCartItem[];
  recentlyViewed: BuyerCatalogItem[];
  sellerCartExpiryMinutes: SellerCartExpiryMap;
}

const DEFAULT_EXPIRY_MAP: SellerCartExpiryMap = {
  DAIRY: null,
  DFARM_STORE: null,
};

function makeCartKey(ownershipType: string, productId: string): string {
  return `${String(ownershipType).toUpperCase()}:${String(productId).toLowerCase()}`;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function expiryScopeForOwnership(ownershipType: BuyerStoreOwnershipType): SellerExpiryScope {
  return ownershipType === 'DFARM_STORE' ? 'DFARM_STORE' : 'DAIRY';
}

function normalizeExpiryMinutes(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > 43200) {
    return null;
  }
  return num;
}

function normalizeExpiryMap(raw: unknown): SellerCartExpiryMap {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_EXPIRY_MAP };
  const record = raw as Record<string, unknown>;
  return {
    DAIRY: normalizeExpiryMinutes(record.DAIRY),
    DFARM_STORE: normalizeExpiryMinutes(record.DFARM_STORE),
  };
}

function normalizePersistedItem(raw: any, fallbackIso: string): BuyerCartItem | null {
  if (!raw || typeof raw !== 'object' || !raw.productId || !raw.ownershipType) return null;
  const lastSyncedAt =
    typeof raw.lastSyncedAt === 'string' && raw.lastSyncedAt.trim() ? raw.lastSyncedAt : fallbackIso;
  const addedAt =
    typeof raw.addedAt === 'string' && raw.addedAt.trim() ? raw.addedAt : lastSyncedAt;
  const quantity = Math.floor(Number(raw.quantity || 0));
  const unitPrice = Number(raw.unitPrice);
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
    return null;
  }
  return {
    ...raw,
    key: raw.key || makeCartKey(raw.ownershipType, raw.productId),
    quantity,
    unitPrice,
    maxStock:
      raw.maxStock !== null && raw.maxStock !== undefined && Number.isFinite(Number(raw.maxStock))
        ? Number(raw.maxStock)
        : null,
    isAvailable: raw.isAvailable !== false,
    addedAt,
    lastSyncedAt,
    changeNotice: typeof raw.changeNotice === 'string' ? raw.changeNotice : null,
  };
}

export function pruneExpiredCartItems(
  items: readonly BuyerCartItem[],
  expiryBySeller: SellerCartExpiryMap,
  nowMs: number = Date.now()
): { kept: BuyerCartItem[]; removed: BuyerCartItem[] } {
  const kept: BuyerCartItem[] = [];
  const removed: BuyerCartItem[] = [];

  for (const item of items) {
    const scope = expiryScopeForOwnership(item.ownershipType);
    const limitMinutes = normalizeExpiryMinutes(expiryBySeller[scope]);
    if (limitMinutes === null) {
      kept.push(item);
      continue;
    }
    const addedMs = Date.parse(item.addedAt || item.lastSyncedAt || '');
    if (Number.isNaN(addedMs)) {
      kept.push(item);
      continue;
    }
    if (nowMs - addedMs >= limitMinutes * 60_000) {
      removed.push(item);
    } else {
      kept.push(item);
    }
  }

  return { kept, removed };
}

function buildExpiredNotice(removed: readonly BuyerCartItem[]): string | null {
  if (removed.length === 0) return null;
  const sellerNames = Array.from(new Set(removed.map((i) => i.sellerName).filter(Boolean)));
  if (sellerNames.length === 1) {
    return `${removed.length} unplaced item(s) from ${sellerNames[0]} expired and were removed from your cart.`;
  }
  return `${removed.length} unplaced item(s) expired based on seller cart timer settings and were removed from your cart.`;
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
const NATIVE_FILE_PREFIX = 'dfarm_buyer_cart_v1_';

function hasWebLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function getNativeCartFile(scopeKey: string): {
  exists: boolean;
  create: () => void;
  textSync: () => string;
  writeSync: (content: string) => void;
} | null {
  try {
    // Dynamically required so web bundles and Jest tests without native FileSystem keep working cleanly.
    const fsModule = require('expo-file-system');
    const FileCtor = fsModule?.File;
    const PathsObj = fsModule?.Paths;
    if (!FileCtor || !PathsObj?.document) return null;
    const safeScope = scopeKey.replace(/[^a-zA-Z0-9_-]/g, '_');
    return new FileCtor(PathsObj.document, `${NATIVE_FILE_PREFIX}${safeScope}.json`);
  } catch {
    return null;
  }
}

function safePersistCart(
  scopeKey: string,
  items: BuyerCartItem[],
  recentlyViewed: BuyerCatalogItem[],
  sellerCartExpiryMinutes: SellerCartExpiryMap
): void {
  const serialized = JSON.stringify({
    items,
    recentlyViewed,
    sellerCartExpiryMinutes,
  } satisfies PersistedCartPayload);

  try {
    if (hasWebLocalStorage()) {
      localStorage.setItem(`${STORAGE_PREFIX}${scopeKey}`, serialized);
      return;
    }
    const nativeFile = getNativeCartFile(scopeKey);
    if (!nativeFile) return;
    if (!nativeFile.exists) {
      nativeFile.create();
    }
    nativeFile.writeSync(serialized);
  } catch {}
}

function safeLoadCart(scopeKey: string): PersistedCartPayload | null {
  try {
    let raw: string | null = null;
    if (hasWebLocalStorage()) {
      raw = localStorage.getItem(`${STORAGE_PREFIX}${scopeKey}`);
    } else {
      const nativeFile = getNativeCartFile(scopeKey);
      if (nativeFile && nativeFile.exists) {
        raw = nativeFile.textSync();
      }
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const fallbackIso = new Date().toISOString();
    const items = Array.isArray(parsed?.items)
      ? parsed.items
          .map((item: unknown) => normalizePersistedItem(item, fallbackIso))
          .filter((item: BuyerCartItem | null): item is BuyerCartItem => item !== null)
      : [];
    return {
      items,
      recentlyViewed: Array.isArray(parsed?.recentlyViewed) ? parsed.recentlyViewed : [],
      sellerCartExpiryMinutes: normalizeExpiryMap(parsed?.sellerCartExpiryMinutes),
    };
  } catch {
    return null;
  }
}

interface BuyerCartState {
  scopeKey: string;
  isHydrated: boolean;
  items: BuyerCartItem[];
  recentlyViewed: BuyerCatalogItem[];
  sellerCartExpiryMinutes: SellerCartExpiryMap;
  lastRefreshedAt: string | null;
  expiredNotice: string | null;
  setScope: (dairyId: string | null | undefined, buyerId: string | null | undefined) => void;
  setSellerCartExpiry: (partial: Partial<SellerCartExpiryMap>) => number;
  pruneExpiredItems: (nowMs?: number) => number;
  clearExpiredNotice: () => void;
  addItem: (product: BuyerCatalogItem, deltaQty?: number) => BuyerCartMutationOutcome;
  setQuantity: (key: string, quantity: number) => BuyerCartMutationOutcome;
  removeItem: (key: string) => void;
  clearCart: () => void;
  recordRecentlyViewed: (product: BuyerCatalogItem) => void;
  applyRefreshResults: (
    results: readonly BuyerCartRefreshResultItem[],
    refreshedAt: string,
    sellerCartExpiryMinutes?: Partial<SellerCartExpiryMap>
  ) => {
    hasChanges: boolean;
    changedCount: number;
    expiredCount: number;
  };
  syncPricesFromQuote: (sellerGroups: readonly BuyerCheckoutSellerQuote[]) => number;
}

export const useBuyerCartStore = create<BuyerCartState>((set, get) => ({
  scopeKey: 'default',
  isHydrated: false,
  items: [],
  recentlyViewed: [],
  sellerCartExpiryMinutes: { ...DEFAULT_EXPIRY_MAP },
  lastRefreshedAt: null,
  expiredNotice: null,

  setScope: (dairyId, buyerId) => {
    const nextScope = `${dairyId || 'none'}:${buyerId || 'anon'}`;
    if (get().scopeKey === nextScope && get().isHydrated) return;
    const loaded = safeLoadCart(nextScope);
    const expiryMap = loaded?.sellerCartExpiryMinutes || { ...DEFAULT_EXPIRY_MAP };
    const { kept, removed } = pruneExpiredCartItems(loaded?.items || [], expiryMap);
    const expiredNotice = buildExpiredNotice(removed);

    set({
      scopeKey: nextScope,
      isHydrated: true,
      items: kept,
      recentlyViewed: loaded?.recentlyViewed || [],
      sellerCartExpiryMinutes: expiryMap,
      lastRefreshedAt: null,
      expiredNotice,
    });

    if (removed.length > 0) {
      safePersistCart(nextScope, kept, loaded?.recentlyViewed || [], expiryMap);
    }
  },

  setSellerCartExpiry: (partial) => {
    const current = get().sellerCartExpiryMinutes;
    const nextExpiry: SellerCartExpiryMap = {
      DAIRY: partial.DAIRY !== undefined ? normalizeExpiryMinutes(partial.DAIRY) : current.DAIRY,
      DFARM_STORE:
        partial.DFARM_STORE !== undefined
          ? normalizeExpiryMinutes(partial.DFARM_STORE)
          : current.DFARM_STORE,
    };

    const { kept, removed } = pruneExpiredCartItems(get().items, nextExpiry);
    const expiryChanged =
      nextExpiry.DAIRY !== current.DAIRY || nextExpiry.DFARM_STORE !== current.DFARM_STORE;

    if (!expiryChanged && removed.length === 0) return 0;

    set({
      sellerCartExpiryMinutes: nextExpiry,
      items: kept,
      ...(removed.length > 0 ? { expiredNotice: buildExpiredNotice(removed) } : {}),
    });
    safePersistCart(get().scopeKey, kept, get().recentlyViewed, nextExpiry);
    return removed.length;
  },

  pruneExpiredItems: (nowMs = Date.now()) => {
    const { kept, removed } = pruneExpiredCartItems(
      get().items,
      get().sellerCartExpiryMinutes,
      nowMs
    );
    if (removed.length === 0) return 0;

    set({
      items: kept,
      expiredNotice: buildExpiredNotice(removed),
    });
    safePersistCart(get().scopeKey, kept, get().recentlyViewed, get().sellerCartExpiryMinutes);
    return removed.length;
  },

  clearExpiredNotice: () => set({ expiredNotice: null }),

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

    const nowIso = new Date().toISOString();
    const { kept, removed } = pruneExpiredCartItems(
      get().items,
      get().sellerCartExpiryMinutes,
      Date.parse(nowIso)
    );
    const key = makeCartKey(product.ownershipType, product.id);
    const items = [...kept];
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
        if (removed.length > 0) {
          set({ items: kept, expiredNotice: buildExpiredNotice(removed) });
          safePersistCart(get().scopeKey, kept, get().recentlyViewed, get().sellerCartExpiryMinutes);
        }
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
        lastSyncedAt: nowIso,
        // Preserve addedAt so increasing quantity does not reset seller expiry timer
        addedAt: current.addedAt || current.lastSyncedAt || nowIso,
      };
    } else {
      if (maxStock !== null && addQty > maxStock) {
        if (removed.length > 0) {
          set({ items: kept, expiredNotice: buildExpiredNotice(removed) });
          safePersistCart(get().scopeKey, kept, get().recentlyViewed, get().sellerCartExpiryMinutes);
        }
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
        addedAt: nowIso,
        lastSyncedAt: nowIso,
        changeNotice: null,
      });
    }

    set({
      items,
      ...(removed.length > 0 ? { expiredNotice: buildExpiredNotice(removed) } : {}),
    });
    safePersistCart(get().scopeKey, items, get().recentlyViewed, get().sellerCartExpiryMinutes);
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
    safePersistCart(get().scopeKey, items, get().recentlyViewed, get().sellerCartExpiryMinutes);
    return { ok: true };
  },

  removeItem: (key) => {
    const items = get().items.filter((i) => i.key !== key);
    set({ items });
    safePersistCart(get().scopeKey, items, get().recentlyViewed, get().sellerCartExpiryMinutes);
  },

  clearCart: () => {
    set({ items: [], expiredNotice: null });
    safePersistCart(get().scopeKey, [], get().recentlyViewed, get().sellerCartExpiryMinutes);
  },

  recordRecentlyViewed: (product) => {
    const key = makeCartKey(product.ownershipType, product.id);
    const rest = get().recentlyViewed.filter(
      (p) => makeCartKey(p.ownershipType, p.id) !== key
    );
    const next = [product, ...rest].slice(0, 10);
    set({ recentlyViewed: next });
    safePersistCart(get().scopeKey, get().items, next, get().sellerCartExpiryMinutes);
  },

  applyRefreshResults: (results, refreshedAt, sellerCartExpiryMinutes) => {
    const currentExpiry = get().sellerCartExpiryMinutes;
    const nextExpiry: SellerCartExpiryMap = sellerCartExpiryMinutes
      ? {
          DAIRY:
            sellerCartExpiryMinutes.DAIRY !== undefined
              ? normalizeExpiryMinutes(sellerCartExpiryMinutes.DAIRY)
              : currentExpiry.DAIRY,
          DFARM_STORE:
            sellerCartExpiryMinutes.DFARM_STORE !== undefined
              ? normalizeExpiryMinutes(sellerCartExpiryMinutes.DFARM_STORE)
              : currentExpiry.DFARM_STORE,
        }
      : currentExpiry;

    const byKey = new Map<string, BuyerCartRefreshResultItem>();
    for (const r of results) {
      byKey.set(makeCartKey(r.ownershipType, r.productId), r);
    }

    let changedCount = 0;
    const updatedItems = get().items.map((existing) => {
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
      const priceDiffers =
        latest.sellingPrice !== null &&
        Number.isFinite(latest.sellingPrice) &&
        Math.abs(latest.sellingPrice - existing.unitPrice) > 0.009;
      if ((r.priceChanged || priceDiffers) && latest.sellingPrice !== null) {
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
        // Preserve addedAt across automatic price & stock refreshes
        addedAt: existing.addedAt || existing.lastSyncedAt || refreshedAt,
      };
    });

    const parsedNow = Date.parse(refreshedAt);
    const { kept, removed } = pruneExpiredCartItems(
      updatedItems,
      nextExpiry,
      Number.isNaN(parsedNow) ? Date.now() : parsedNow
    );

    set({
      items: kept,
      sellerCartExpiryMinutes: nextExpiry,
      lastRefreshedAt: refreshedAt,
      ...(removed.length > 0 ? { expiredNotice: buildExpiredNotice(removed) } : {}),
    });
    safePersistCart(get().scopeKey, kept, get().recentlyViewed, nextExpiry);
    return {
      hasChanges: changedCount > 0 || removed.length > 0,
      changedCount,
      expiredCount: removed.length,
    };
  },

  syncPricesFromQuote: (sellerGroups) => {
    if (get().items.length === 0) return 0;
    const quotePriceByKey = new Map<string, { unitPrice: number; isAvailable: boolean; availableStock: number | null; issue: string | null }>();
    for (const group of sellerGroups) {
      for (const line of group.items || []) {
        quotePriceByKey.set(makeCartKey(line.sourceType, line.productId), {
          unitPrice: line.unitPrice,
          isAvailable: line.isAvailable,
          availableStock: line.availableStock,
          issue: line.issue,
        });
      }
    }

    const nowIso = new Date().toISOString();
    let updatedCount = 0;
    const nextItems = get().items.map((existing) => {
      const q = quotePriceByKey.get(existing.key);
      if (!q) return existing;
      const priceDiffers =
        Number.isFinite(q.unitPrice) && Math.abs(q.unitPrice - existing.unitPrice) > 0.009;
      if (!priceDiffers && q.isAvailable === existing.isAvailable) {
        return existing;
      }
      updatedCount++;
      return {
        ...existing,
        unitPrice: priceDiffers ? q.unitPrice : existing.unitPrice,
        isAvailable: q.isAvailable,
        maxStock: q.availableStock !== null ? q.availableStock : existing.maxStock,
        changeNotice: priceDiffers
          ? `Price updated: ₹${existing.unitPrice.toFixed(2)} → ₹${q.unitPrice.toFixed(2)}`
          : q.issue || (!q.isAvailable ? 'Currently out of stock.' : null),
        lastSyncedAt: nowIso,
      };
    });

    if (updatedCount > 0) {
      set({ items: nextItems });
      safePersistCart(get().scopeKey, nextItems, get().recentlyViewed, get().sellerCartExpiryMinutes);
    }
    return updatedCount;
  },
}));
