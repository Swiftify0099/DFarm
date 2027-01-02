// ==============================================================================
// DFARM - MILK BUYER MODULE (PROMPT 4)
// SHARED BUYER CATALOGUE, DELIVERY ADDRESS & PROMPT 5 CONTRACT TYPES
// ==============================================================================

import type { ProductAvailabilityStatus, ProductUnit, StoreCategoryDTO, StoreOwnershipType } from './store.js';

export const DELIVERY_AVAILABILITY_NEUTRAL_NOTICE =
  'Delivery availability will be confirmed at checkout.';

export const BUYER_ADDRESS_LABELS = ['HOME', 'WORK', 'OTHER'] as const;
export type BuyerAddressLabel = (typeof BUYER_ADDRESS_LABELS)[number];

export const BUYER_COORD_SOURCES = ['GPS', 'PIN_ADJUST', 'GEOCODE'] as const;
export type BuyerCoordSource = (typeof BUYER_COORD_SOURCES)[number];

export interface BuyerCatalogItemDTO {
  id: string;
  ownershipType: StoreOwnershipType;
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
  unit: ProductUnit;
  packSize: string | null;
  availableStockQuantity: number | null;
  availabilityStatus: ProductAvailabilityStatus;
  isAvailable: boolean;
  isLowStock: boolean;
  isOutOfStock: boolean;
  milkCategory?: 'COW' | 'BUFFALO' | 'MIXED';
  pricingMode?: 'FLAT_PER_LITER' | 'QUALITY_FORMULA' | null;
  fulfillmentOwner: 'DAIRY' | 'DFARM';
  updatedAt: string | null;
}

export interface BuyerHomeCatalogDTO {
  dairy: {
    id: string;
    name: string;
    code: string | null;
    hasOwnShop: boolean;
    status: string;
    cartExpiryMinutes?: number | null;
  };
  banners: readonly unknown[];
  categories: StoreCategoryDTO[];
  dairyMilk: BuyerCatalogItemDTO[];
  dairyStore: {
    enabled: boolean;
    categories: StoreCategoryDTO[];
    products: BuyerCatalogItemDTO[];
  };
  centralStore: {
    enabled: true;
    sellerName: 'DFarm Central Store';
    categories: StoreCategoryDTO[];
    products: BuyerCatalogItemDTO[];
    cartExpiryMinutes?: number | null;
  };
  deliveryNotice: string;
  fetchedAt: string;
}

export interface BuyerAddressDTO {
  id: string;
  globalCustomerId: string;
  buyerMembershipId: string;
  organizationId: string;
  label: BuyerAddressLabel;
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
  coordSource: BuyerCoordSource | null;
  isDefault: boolean;
  deliveryEligibilityNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface BuyerNotificationDTO {
  id: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  createdAt: string | null;
}

/**
 * Typed service contracts reserved for Prompt 5 (Order Lifecycle & Quotes).
 * Prompt 4 does NOT implement these endpoints or return fake responses.
 */
export interface BuyerCheckoutSellerGroupContract {
  ownershipType: StoreOwnershipType;
  sellerId: string;
  sellerName: string;
  items: {
    productId: string;
    ownershipType: StoreOwnershipType;
    quantity: number;
    expectedUnitPrice: number;
  }[];
}

export interface BuyerCheckoutQuoteRequestContract {
  addressId: string;
  sellerGroups: BuyerCheckoutSellerGroupContract[];
}
