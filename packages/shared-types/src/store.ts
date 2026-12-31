// ==============================================================================
// DFARM - MILK BUYER MODULE (PROMPT 3)
// SHARED TYPES FOR DAIRY STORE, DFARM CENTRAL STORE & DAIRY MILK OFFERINGS
// ==============================================================================

export const STORE_OWNERSHIP_TYPES = ['DAIRY_STORE', 'DFARM_STORE', 'DAIRY_MILK'] as const;
export type StoreOwnershipType = (typeof STORE_OWNERSHIP_TYPES)[number];

export const PRODUCT_UNITS = [
  'LITRE',
  'ML',
  'KG',
  'GRAM',
  'PACK',
  'PIECE',
  'JAR',
  'BOTTLE',
] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];

export const PRODUCT_AVAILABILITY_STATUSES = [
  'AVAILABLE',
  'OUT_OF_STOCK',
  'UNAVAILABLE',
] as const;
export type ProductAvailabilityStatus = (typeof PRODUCT_AVAILABILITY_STATUSES)[number];

export const CENTRAL_PRODUCT_VISIBILITIES = ['VISIBLE', 'HIDDEN'] as const;
export type CentralProductVisibility = (typeof CENTRAL_PRODUCT_VISIBILITIES)[number];

export const STORE_STOCK_MOVEMENT_TYPES = [
  'OPENING_STOCK',
  'STOCK_IN',
  'STOCK_OUT',
  'ADJUSTMENT',
  'SET_STOCK',
] as const;
export type StoreStockMovementType = (typeof STORE_STOCK_MOVEMENT_TYPES)[number];

export interface DefaultStoreCategorySeed {
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
}

export const DEFAULT_STORE_CATEGORIES: readonly DefaultStoreCategorySeed[] = [
  {
    slug: 'fresh-dairy-products',
    name: 'Fresh Dairy Products',
    description: 'Freshly prepared daily dairy offerings.',
    sortOrder: 1,
  },
  {
    slug: 'curd-yogurt',
    name: 'Curd & Yogurt',
    description: 'Curd, dahi, lassi, buttermilk, and flavored yogurt.',
    sortOrder: 2,
  },
  {
    slug: 'paneer-cheese',
    name: 'Paneer & Cheese',
    description: 'Fresh paneer, cottage cheese, and artisan cheeses.',
    sortOrder: 3,
  },
  {
    slug: 'ghee-butter',
    name: 'Ghee & Butter',
    description: 'Pure desi ghee, cultured butter, and white butter.',
    sortOrder: 4,
  },
  {
    slug: 'other-dairy-products',
    name: 'Other Dairy Products',
    description: 'Khoya, shrikhand, sweets, and approved allied products.',
    sortOrder: 5,
  },
];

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
