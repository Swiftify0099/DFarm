import type { ImageSourcePropType } from 'react-native';
import { resolveBuyerImageUrl, type BuyerStoreOwnershipType } from './buyerApi';

export const BUYER_MEDIA = {
  heroFreshness: require('../../../assets/buyer/hero-freshness-banner.jpg') as ImageSourcePropType,
  cowMilk: require('../../../assets/buyer/product-cow-milk.jpg') as ImageSourcePropType,
  buffaloMilk: require('../../../assets/buyer/product-buffalo-milk.jpg') as ImageSourcePropType,
  curd: require('../../../assets/buyer/product-curd.jpg') as ImageSourcePropType,
  paneer: require('../../../assets/buyer/product-paneer.jpg') as ImageSourcePropType,
  ghee: require('../../../assets/buyer/product-ghee.jpg') as ImageSourcePropType,
  cheese: require('../../../assets/buyer/product-cheese.jpg') as ImageSourcePropType,
  catDairy: require('../../../assets/buyer/cat-dairy.jpg') as ImageSourcePropType,
  catGroceries: require('../../../assets/buyer/cat-groceries.jpg') as ImageSourcePropType,
  catOthers: require('../../../assets/buyer/cat-others.jpg') as ImageSourcePropType,
} as const;

export interface ProductMediaLookup {
  imageUrl?: string | null;
  name?: string | null;
  categoryName?: string | null;
  ownershipType?: BuyerStoreOwnershipType | string | null;
  milkCategory?: string | null;
}

export function getBuyerProductImageSource(item: ProductMediaLookup): ImageSourcePropType {
  const remoteUri = resolveBuyerImageUrl(item.imageUrl);
  if (remoteUri) {
    return { uri: remoteUri };
  }

  const haystack = `${item.name || ''} ${item.categoryName || ''} ${item.milkCategory || ''}`.toLowerCase();

  if (haystack.includes('buffalo')) return BUYER_MEDIA.buffaloMilk;
  if (haystack.includes('cow')) return BUYER_MEDIA.cowMilk;
  if (haystack.includes('curd') || haystack.includes('dahi') || haystack.includes('yogurt') || haystack.includes('lassi')) {
    return BUYER_MEDIA.curd;
  }
  if (haystack.includes('paneer') || haystack.includes('cottage')) return BUYER_MEDIA.paneer;
  if (haystack.includes('ghee') || haystack.includes('butter') || haystack.includes('makkhan')) {
    return BUYER_MEDIA.ghee;
  }
  if (haystack.includes('cheese')) return BUYER_MEDIA.cheese;
  if (item.ownershipType === 'DAIRY_MILK' || haystack.includes('milk')) return BUYER_MEDIA.cowMilk;
  if (item.ownershipType === 'DFARM_STORE') return BUYER_MEDIA.catGroceries;
  return BUYER_MEDIA.catDairy;
}

export interface CategoryMediaLookup {
  imageUrl?: string | null;
  slug?: string | null;
  name?: string | null;
}

export function getBuyerCategoryImageSource(category: CategoryMediaLookup): ImageSourcePropType {
  const remoteUri = resolveBuyerImageUrl(category.imageUrl);
  if (remoteUri) {
    return { uri: remoteUri };
  }

  const haystack = `${category.slug || ''} ${category.name || ''}`.toLowerCase();
  if (haystack.includes('buffalo')) return BUYER_MEDIA.buffaloMilk;
  if (haystack.includes('curd') || haystack.includes('yogurt') || haystack.includes('dahi') || haystack.includes('lassi')) {
    return BUYER_MEDIA.curd;
  }
  if (haystack.includes('paneer')) return BUYER_MEDIA.paneer;
  if (haystack.includes('cheese')) return BUYER_MEDIA.cheese;
  if (haystack.includes('ghee') || haystack.includes('butter') || haystack.includes('makkhan')) {
    return BUYER_MEDIA.ghee;
  }
  if (haystack.includes('grocer')) return BUYER_MEDIA.catGroceries;
  if (haystack.includes('fresh-milk') || /\bmilk\b/.test(haystack)) return BUYER_MEDIA.cowMilk;
  if (haystack.includes('fresh-dairy') || haystack.includes('dairy')) return BUYER_MEDIA.catDairy;
  return BUYER_MEDIA.catOthers;
}
