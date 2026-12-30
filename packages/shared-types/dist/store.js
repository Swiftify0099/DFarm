// ==============================================================================
// DFARM - MILK BUYER MODULE (PROMPT 3)
// SHARED TYPES FOR DAIRY STORE, DFARM CENTRAL STORE & DAIRY MILK OFFERINGS
// ==============================================================================
export const STORE_OWNERSHIP_TYPES = ['DAIRY_STORE', 'DFARM_STORE', 'DAIRY_MILK'];
export const PRODUCT_UNITS = [
    'LITRE',
    'ML',
    'KG',
    'GRAM',
    'PACK',
    'PIECE',
    'JAR',
    'BOTTLE',
];
export const PRODUCT_AVAILABILITY_STATUSES = [
    'AVAILABLE',
    'OUT_OF_STOCK',
    'UNAVAILABLE',
];
export const CENTRAL_PRODUCT_VISIBILITIES = ['VISIBLE', 'HIDDEN'];
export const STORE_STOCK_MOVEMENT_TYPES = [
    'OPENING_STOCK',
    'STOCK_IN',
    'STOCK_OUT',
    'ADJUSTMENT',
    'SET_STOCK',
];
export const DEFAULT_STORE_CATEGORIES = [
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
//# sourceMappingURL=store.js.map