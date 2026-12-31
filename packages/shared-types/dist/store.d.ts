export declare const STORE_OWNERSHIP_TYPES: readonly ["DAIRY_STORE", "DFARM_STORE", "DAIRY_MILK"];
export type StoreOwnershipType = (typeof STORE_OWNERSHIP_TYPES)[number];
export declare const PRODUCT_UNITS: readonly ["LITRE", "ML", "KG", "GRAM", "PACK", "PIECE", "JAR", "BOTTLE"];
export type ProductUnit = (typeof PRODUCT_UNITS)[number];
export declare const PRODUCT_AVAILABILITY_STATUSES: readonly ["AVAILABLE", "OUT_OF_STOCK", "UNAVAILABLE"];
export type ProductAvailabilityStatus = (typeof PRODUCT_AVAILABILITY_STATUSES)[number];
export declare const CENTRAL_PRODUCT_VISIBILITIES: readonly ["VISIBLE", "HIDDEN"];
export type CentralProductVisibility = (typeof CENTRAL_PRODUCT_VISIBILITIES)[number];
export declare const STORE_STOCK_MOVEMENT_TYPES: readonly ["OPENING_STOCK", "STOCK_IN", "STOCK_OUT", "ADJUSTMENT", "SET_STOCK"];
export type StoreStockMovementType = (typeof STORE_STOCK_MOVEMENT_TYPES)[number];
export interface DefaultStoreCategorySeed {
    slug: string;
    name: string;
    description: string;
    sortOrder: number;
}
export declare const DEFAULT_STORE_CATEGORIES: readonly DefaultStoreCategorySeed[];
export interface StoreCategoryDTO {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    imageUrl?: string | null;
    hasImage?: boolean;
    imageMimeType?: string | null;
    imageOriginalName?: string | null;
    sortOrder: number;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
}
export interface CentralInventoryLocationDTO {
    id: string;
    code: string;
    name: string;
    locationType: 'WAREHOUSE' | 'HUB' | 'COLD_STORAGE';
    isDefault: boolean;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
}
export interface BaseStoreProductDTO {
    id: string;
    ownershipType: StoreOwnershipType;
    sku: string;
    name: string;
    description: string | null;
    categoryId: string | null;
    categoryName: string | null;
    imageUrl: string | null;
    hasImage: boolean;
    imageMimeType: string | null;
    imageOriginalName: string | null;
    sellingPrice: number;
    unit: ProductUnit;
    packSize: string | null;
    stockQuantity: number;
    lowStockThreshold: number;
    isLowStock: boolean;
    isOutOfStock: boolean;
    availabilityStatus: ProductAvailabilityStatus;
    isActive: boolean;
    version: number;
    createdBy: string | null;
    updatedBy: string | null;
    createdAt: string;
    updatedAt: string;
}
export interface DairyStoreProductDTO extends BaseStoreProductDTO {
    ownershipType: 'DAIRY_STORE';
    organizationId: string;
}
export interface CentralStoreProductDTO extends BaseStoreProductDTO {
    ownershipType: 'DFARM_STORE';
    locationId: string;
    locationCode: string | null;
    locationName: string | null;
    visibilityStatus: CentralProductVisibility;
}
export interface StoreStockMovementDTO {
    id: string;
    productId: string;
    movementType: StoreStockMovementType;
    deltaQuantity: number;
    balanceBefore: number;
    balanceAfter: number;
    previousVersion: number;
    newVersion: number;
    reason: string | null;
    actorUserId: string | null;
    createdAt: string;
}
export interface DairyStoreAccessDTO {
    organizationId: string;
    hasOwnShop: boolean;
    canRead: boolean;
    canManage: boolean;
    dairyStatus: string;
}
/**
 * Read-only projection of Dairy Milk offerings derived strictly from authoritative
 * `dairy_sales_rate_configs` and `milk_tanks` inventory. Never creates duplicate editable milk prices.
 */
export interface DairyMilkOfferingDTO {
    ownershipType: 'DAIRY_MILK';
    organizationId: string;
    milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
    displayName: string;
    ratePerLiter: number | null;
    pricingMode: 'FLAT_PER_LITER' | 'QUALITY_FORMULA' | null;
    rateConfigId: string | null;
    availableStockQuantity: number;
    measurementUnit: 'LITERS' | 'KG';
    hasActiveRate: boolean;
    alwaysDairyOffered: true;
    fulfillmentOwner: 'DAIRY';
    note: string;
}
export interface StoreInventorySummaryDTO {
    totalProducts: number;
    activeProducts: number;
    inactiveProducts: number;
    lowStockProducts: number;
    outOfStockProducts: number;
}
//# sourceMappingURL=store.d.ts.map