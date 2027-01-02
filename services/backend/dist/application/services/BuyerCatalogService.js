import { DELIVERY_AVAILABILITY_NEUTRAL_NOTICE, roundHalfUp, } from '@dfarm/shared-types';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { BadRequestError, ForbiddenError, NotFoundError, } from '../../shared/errors/app-error.js';
import { buyerDeliveryPolicyService } from './BuyerDeliveryPolicyService.js';
import { dairyStoreService } from './DairyStoreService.js';
import { ProductImageStorage } from './ProductImageStorage.js';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function toIso(val) {
    if (!val)
        return null;
    if (val instanceof Date)
        return val.toISOString();
    return String(val);
}
function mapCentralCategoryRow(row) {
    const storageKey = row.image_storage_key || null;
    return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        description: row.description ?? null,
        imageUrl: ProductImageStorage.buildSignedImagePath({
            scope: 'CENTRAL_CATEGORY',
            productId: row.id,
            storageKey,
        }),
        hasImage: Boolean(storageKey),
        imageMimeType: row.image_mime_type ?? null,
        imageOriginalName: row.image_original_name ?? null,
        sortOrder: Number(row.sort_order ?? 0),
        isActive: Boolean(row.is_active),
        createdAt: toIso(row.created_at) || new Date(0).toISOString(),
        updatedAt: toIso(row.updated_at) || new Date(0).toISOString(),
    };
}
function mapTenantCategoryRow(row) {
    return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        description: row.description ?? null,
        sortOrder: Number(row.sort_order ?? 0),
        isActive: Boolean(row.is_active),
        createdAt: toIso(row.created_at) || new Date(0).toISOString(),
        updatedAt: toIso(row.updated_at) || new Date(0).toISOString(),
    };
}
export class BuyerCatalogService {
    async getDairyMeta(organizationId) {
        if (!UUID_RE.test(String(organizationId || ''))) {
            throw new BadRequestError('Invalid Dairy organization identifier.', 'INVALID_UUID');
        }
        const res = await db.query(`SELECT id, name, code, status, COALESCE(has_own_shop, FALSE) AS has_own_shop
       FROM organizations
       WHERE id = $1
       LIMIT 1;`, [organizationId]);
        if (res.rows.length === 0) {
            throw new NotFoundError('Dairy organization not found.', 'DAIRY_NOT_FOUND');
        }
        const row = res.rows[0];
        return {
            id: row.id,
            name: String(row.name || 'DFarm Dairy'),
            code: row.code ?? null,
            hasOwnShop: row.has_own_shop === true,
            status: String(row.status || '').toUpperCase(),
        };
    }
    async listDairyMilkItems(organizationId, dairyName) {
        const dairy = dairyName
            ? { id: organizationId, name: dairyName }
            : await this.getDairyMeta(organizationId);
        const offerings = await dairyStoreService.listMilkOfferings(organizationId);
        return offerings.map((m) => {
            const unit = m.measurementUnit === 'KG' ? 'KG' : 'LITRE';
            const stock = roundHalfUp(Number(m.availableStockQuantity || 0), 3);
            const isOutOfStock = stock <= 0;
            const availabilityStatus = !m.hasActiveRate
                ? 'UNAVAILABLE'
                : isOutOfStock
                    ? 'OUT_OF_STOCK'
                    : 'AVAILABLE';
            const isAvailable = m.hasActiveRate && !isOutOfStock;
            return {
                id: `milk-${m.milkCategory.toLowerCase()}`,
                ownershipType: 'DAIRY_MILK',
                sellerId: dairy.id,
                sellerName: dairy.name,
                sellerTypeLabel: 'Dairy Milk',
                sku: `MILK-${m.milkCategory}`,
                name: m.displayName,
                description: `Fresh ${m.displayName.toLowerCase()} offered directly by ${dairy.name}. Priced from approved Dairy sales rates.`,
                categoryId: null,
                categorySlug: 'fresh-milk',
                categoryName: 'Fresh Milk',
                imageUrl: null,
                sellingPrice: m.ratePerLiter !== null ? roundHalfUp(Number(m.ratePerLiter), 2) : null,
                unit,
                packSize: unit === 'KG' ? '1 kg' : '1 L',
                availableStockQuantity: stock,
                availabilityStatus,
                isAvailable,
                isLowStock: stock > 0 && stock <= 10,
                isOutOfStock,
                milkCategory: m.milkCategory,
                pricingMode: m.pricingMode,
                fulfillmentOwner: 'DAIRY',
                updatedAt: null,
            };
        });
    }
    async listDairyStoreSection(organizationId, options = {}) {
        const dairy = options.dairyMeta || (await this.getDairyMeta(organizationId));
        const enabled = dairy.status === 'ACTIVE' && dairy.hasOwnShop === true;
        if (!enabled) {
            if (options.requireEnabled) {
                throw new ForbiddenError(dairy.status !== 'ACTIVE'
                    ? 'This Dairy is currently inactive.'
                    : 'This Dairy does not have its own shop enabled.', dairy.status !== 'ACTIVE' ? 'DAIRY_NOT_ACTIVE' : 'DAIRY_SHOP_NOT_ENABLED');
            }
            return { enabled: false, categories: [], products: [] };
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const catRes = await tenantDb.query(`SELECT * FROM dairy_store_categories
       WHERE organization_id = $1 AND is_active = TRUE
       ORDER BY sort_order ASC, name ASC;`, [organizationId]);
        const categories = catRes.rows.map(mapTenantCategoryRow);
        const categoryMap = new Map(categories.map((c) => [c.id, c]));
        const prodRes = await tenantDb.query(`SELECT * FROM dairy_store_products
       WHERE organization_id = $1
         AND is_active = TRUE
         AND availability_status <> 'UNAVAILABLE'
       ORDER BY created_at DESC;`, [organizationId]);
        const products = prodRes.rows.map((r) => {
            const stock = roundHalfUp(Number(r.stock_quantity || 0), 3);
            const low = roundHalfUp(Number(r.low_stock_threshold || 0), 3);
            const isOutOfStock = stock <= 0 || r.availability_status === 'OUT_OF_STOCK';
            const cat = r.category_id ? categoryMap.get(r.category_id) : undefined;
            return {
                id: r.id,
                ownershipType: 'DAIRY_STORE',
                sellerId: dairy.id,
                sellerName: dairy.name,
                sellerTypeLabel: 'Dairy Store',
                sku: r.sku,
                name: r.name,
                description: r.description ?? null,
                categoryId: r.category_id ?? null,
                categorySlug: cat?.slug ?? null,
                categoryName: cat?.name ?? null,
                imageUrl: ProductImageStorage.buildSignedImagePath({
                    scope: 'DAIRY_STORE',
                    productId: r.id,
                    organizationId: dairy.id,
                    storageKey: r.image_storage_key || null,
                }),
                sellingPrice: roundHalfUp(Number(r.selling_price || 0), 2),
                unit: r.unit,
                packSize: r.pack_size ?? null,
                availableStockQuantity: stock,
                availabilityStatus: isOutOfStock ? 'OUT_OF_STOCK' : r.availability_status,
                isAvailable: !isOutOfStock && r.availability_status === 'AVAILABLE',
                isLowStock: !isOutOfStock && stock <= low,
                isOutOfStock,
                fulfillmentOwner: 'DAIRY',
                updatedAt: toIso(r.updated_at),
            };
        });
        return { enabled: true, categories, products };
    }
    async listCentralStoreSection() {
        const catRes = await db.query(`SELECT * FROM central_store_categories
       WHERE is_active = TRUE
       ORDER BY sort_order ASC, name ASC;`);
        const categories = catRes.rows.map(mapCentralCategoryRow);
        const categoryMap = new Map(categories.map((c) => [c.id, c]));
        const prodRes = await db.query(`SELECT * FROM central_store_products
       WHERE is_active = TRUE
         AND visibility_status = 'VISIBLE'
         AND availability_status <> 'UNAVAILABLE'
       ORDER BY created_at DESC;`);
        const products = prodRes.rows.map((r) => {
            const stock = roundHalfUp(Number(r.stock_quantity || 0), 3);
            const low = roundHalfUp(Number(r.low_stock_threshold || 0), 3);
            const isOutOfStock = stock <= 0 || r.availability_status === 'OUT_OF_STOCK';
            const cat = r.category_id ? categoryMap.get(r.category_id) : undefined;
            return {
                id: r.id,
                ownershipType: 'DFARM_STORE',
                sellerId: 'DFARM_CENTRAL_STORE',
                sellerName: 'DFarm Central Store',
                sellerTypeLabel: 'DFarm Central Store',
                sku: r.sku,
                name: r.name,
                description: r.description ?? null,
                categoryId: r.category_id ?? null,
                categorySlug: cat?.slug ?? null,
                categoryName: cat?.name ?? null,
                imageUrl: ProductImageStorage.buildSignedImagePath({
                    scope: 'DFARM_STORE',
                    productId: r.id,
                    storageKey: r.image_storage_key || null,
                }),
                sellingPrice: roundHalfUp(Number(r.selling_price || 0), 2),
                unit: r.unit,
                packSize: r.pack_size ?? null,
                availableStockQuantity: stock,
                availabilityStatus: isOutOfStock ? 'OUT_OF_STOCK' : r.availability_status,
                isAvailable: !isOutOfStock && r.availability_status === 'AVAILABLE',
                isLowStock: !isOutOfStock && stock <= low,
                isOutOfStock,
                fulfillmentOwner: 'DFARM',
                updatedAt: toIso(r.updated_at),
            };
        });
        return {
            enabled: true,
            sellerName: 'DFarm Central Store',
            categories,
            products,
        };
    }
    async getHomeCatalog(organizationId) {
        const dairy = await this.getDairyMeta(organizationId);
        const [dairyMilk, dairyStore, centralStore, dairyPolicy, centralPolicy] = await Promise.all([
            this.listDairyMilkItems(organizationId, dairy.name),
            this.listDairyStoreSection(organizationId, { requireEnabled: false, dairyMeta: dairy }),
            this.listCentralStoreSection(),
            buyerDeliveryPolicyService.getPolicy('DAIRY', organizationId, dairy.name).catch(() => null),
            buyerDeliveryPolicyService.getPolicy('DFARM_STORE', null, 'DFarm Central Store').catch(() => null),
        ]);
        // Categories shown in Customer Mobile "Shop by Category" come exclusively from Super Admin.
        const categories = [...centralStore.categories].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
        return {
            dairy: {
                ...dairy,
                cartExpiryMinutes: dairyPolicy?.cartExpiryMinutes ?? null,
            },
            banners: [], // No backend banner management table exists; never invent fake banners/discounts
            categories,
            dairyMilk,
            dairyStore,
            centralStore: {
                ...centralStore,
                cartExpiryMinutes: centralPolicy?.cartExpiryMinutes ?? null,
            },
            deliveryNotice: DELIVERY_AVAILABILITY_NEUTRAL_NOTICE,
            fetchedAt: new Date().toISOString(),
        };
    }
    async searchCatalog(params) {
        const dairy = await this.getDairyMeta(params.organizationId);
        const storeFilter = String(params.store || 'ALL').trim().toUpperCase();
        const validStores = new Set(['ALL', 'DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE']);
        if (!validStores.has(storeFilter)) {
            throw new BadRequestError('Invalid store filter.', 'INVALID_STORE_FILTER');
        }
        if (storeFilter === 'DAIRY_STORE' && (!dairy.hasOwnShop || dairy.status !== 'ACTIVE')) {
            throw new ForbiddenError('This Dairy does not have its own shop enabled.', 'DAIRY_SHOP_NOT_ENABLED');
        }
        const pool = [];
        if (storeFilter === 'ALL' || storeFilter === 'DAIRY_MILK') {
            pool.push(...(await this.listDairyMilkItems(params.organizationId, dairy.name)));
        }
        if (storeFilter === 'ALL' || storeFilter === 'DAIRY_STORE') {
            const ds = await this.listDairyStoreSection(params.organizationId, {
                requireEnabled: storeFilter === 'DAIRY_STORE',
                dairyMeta: dairy,
            });
            pool.push(...ds.products);
        }
        if (storeFilter === 'ALL' || storeFilter === 'DFARM_STORE') {
            const cs = await this.listCentralStoreSection();
            pool.push(...cs.products);
        }
        const q = String(params.query || '').trim().toLowerCase();
        const cat = String(params.category || '').trim().toLowerCase();
        const milkCat = String(params.milkCategory || '').trim().toUpperCase();
        const filtered = pool.filter((item) => {
            if (q) {
                const hay = `${item.name} ${item.sku} ${item.categoryName || ''} ${item.sellerName} ${item.description || ''}`.toLowerCase();
                if (!hay.includes(q))
                    return false;
            }
            if (cat && cat !== 'all') {
                const itemCatName = (item.categoryName || '').toLowerCase();
                const itemCatSlug = (item.categorySlug || '').toLowerCase();
                const itemCatDerivedSlug = itemCatName.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
                const isMilkCategoryQuery = (cat === 'milk' || cat === 'fresh-milk') && item.ownershipType === 'DAIRY_MILK';
                if (!isMilkCategoryQuery &&
                    itemCatSlug !== cat &&
                    itemCatName !== cat &&
                    itemCatDerivedSlug !== cat &&
                    (item.categoryId || '').toLowerCase() !== cat) {
                    return false;
                }
            }
            if (milkCat && milkCat !== 'ALL') {
                if (item.ownershipType !== 'DAIRY_MILK' || item.milkCategory !== milkCat) {
                    return false;
                }
            }
            return true;
        });
        return {
            items: filtered,
            total: filtered.length,
            dairyHasOwnShop: dairy.hasOwnShop && dairy.status === 'ACTIVE',
            deliveryNotice: DELIVERY_AVAILABILITY_NEUTRAL_NOTICE,
        };
    }
    async getProductDetail(params) {
        const own = String(params.ownershipType || '').trim().toUpperCase();
        if (own === 'DAIRY_MILK') {
            const items = await this.listDairyMilkItems(params.organizationId);
            const found = items.find((i) => i.id.toLowerCase() === params.productId.toLowerCase());
            if (!found) {
                throw new NotFoundError('Milk offering not found.', 'PRODUCT_NOT_FOUND');
            }
            return found;
        }
        if (own === 'DAIRY_STORE') {
            if (!UUID_RE.test(params.productId)) {
                throw new BadRequestError('Invalid product ID.', 'INVALID_UUID');
            }
            const section = await this.listDairyStoreSection(params.organizationId, { requireEnabled: true });
            const found = section.products.find((p) => p.id === params.productId);
            if (!found) {
                throw new NotFoundError('Dairy Store product not found or unavailable.', 'PRODUCT_NOT_FOUND');
            }
            return found;
        }
        if (own === 'DFARM_STORE') {
            if (!UUID_RE.test(params.productId)) {
                throw new BadRequestError('Invalid product ID.', 'INVALID_UUID');
            }
            const section = await this.listCentralStoreSection();
            const found = section.products.find((p) => p.id === params.productId);
            if (!found) {
                throw new NotFoundError('DFarm Central Store product not found or unavailable.', 'PRODUCT_NOT_FOUND');
            }
            return found;
        }
        throw new BadRequestError('Invalid product ownershipType.', 'INVALID_OWNERSHIP');
    }
    /**
     * Read-only cart refresh: validates current prices & availability without creating orders or mutating stock.
     */
    async refreshCartItems(params) {
        const dairy = await this.getDairyMeta(params.organizationId);
        const [milkItems, dairyStore, centralStore, dairyPolicy, centralPolicy] = await Promise.all([
            this.listDairyMilkItems(params.organizationId, dairy.name),
            this.listDairyStoreSection(params.organizationId, { requireEnabled: false, dairyMeta: dairy }),
            this.listCentralStoreSection(),
            buyerDeliveryPolicyService.getPolicy('DAIRY', params.organizationId, dairy.name).catch(() => null),
            buyerDeliveryPolicyService.getPolicy('DFARM_STORE', null, 'DFarm Central Store').catch(() => null),
        ]);
        const index = new Map();
        for (const i of [...milkItems, ...dairyStore.products, ...centralStore.products]) {
            index.set(`${i.ownershipType}:${i.id.toLowerCase()}`, i);
        }
        const results = params.items.map((reqItem) => {
            const own = String(reqItem.ownershipType || '').toUpperCase();
            const found = index.get(`${own}:${String(reqItem.productId || '').toLowerCase()}`) || null;
            if (!found) {
                return {
                    ownershipType: own,
                    productId: reqItem.productId,
                    found: false,
                    item: null,
                    priceChanged: false,
                    unavailableReason: own === 'DAIRY_STORE' && !dairyStore.enabled
                        ? 'This Dairy Store is no longer enabled.'
                        : 'Product is no longer active or available.',
                };
            }
            const priceChanged = typeof reqItem.expectedUnitPrice === 'number' &&
                found.sellingPrice !== null &&
                Math.abs(found.sellingPrice - reqItem.expectedUnitPrice) > 0.009;
            return {
                ownershipType: own,
                productId: reqItem.productId,
                found: true,
                item: found,
                priceChanged,
                unavailableReason: found.isAvailable ? null : 'Product is currently out of stock or unavailable.',
            };
        });
        return {
            results,
            deliveryNotice: DELIVERY_AVAILABILITY_NEUTRAL_NOTICE,
            refreshedAt: new Date().toISOString(),
            sellerCartExpiryMinutes: {
                DAIRY: dairyPolicy?.cartExpiryMinutes ?? null,
                DFARM_STORE: centralPolicy?.cartExpiryMinutes ?? null,
            },
        };
    }
}
export const buyerCatalogService = new BuyerCatalogService();
//# sourceMappingURL=BuyerCatalogService.js.map