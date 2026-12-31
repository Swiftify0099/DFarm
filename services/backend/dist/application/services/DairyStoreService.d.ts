import { type DairyMilkOfferingDTO, type DairyStoreAccessDTO, type DairyStoreProductDTO, type StoreCategoryDTO, type StoreInventorySummaryDTO, type StoreStockMovementDTO } from '@dfarm/shared-types';
export declare class DairyStoreService {
    /**
     * Reads authoritative Dairy status and `has_own_shop` from the control-plane database.
     * Never trusts any client-supplied value.
     */
    getDairyShopState(organizationId: string): Promise<{
        id: string;
        status: string;
        hasOwnShop: boolean;
    }>;
    getAccess(params: {
        organizationId: string;
        canReadPermission: boolean;
        canManagePermission: boolean;
    }): Promise<DairyStoreAccessDTO>;
    requireShopEnabled(organizationId: string): Promise<void>;
    /**
     * Read-only projection of Dairy Milk offerings (`DAIRY_MILK`).
     * Works identically for BOTH `hasOwnShop = true` and `hasOwnShop = false`.
     * Rates strictly originate from `dairy_sales_rate_configs`; available stock derives from `milk_tanks`.
     */
    listMilkOfferings(organizationId: string): Promise<DairyMilkOfferingDTO[]>;
    private ensureCentralCategorySeeds;
    /**
     * Synchronizes canonical Super Admin-managed categories (`central_store_categories`)
     * into the tenant's `dairy_store_categories` table so foreign keys remain intact while
     * exposing Super Admin's category images and active status as the single source of truth.
     */
    private syncCentralCategoriesToTenant;
    private resolveTenantCategoryId;
    ensureDefaultCategories(organizationId: string): Promise<StoreCategoryDTO[]>;
    listCategories(organizationId: string): Promise<StoreCategoryDTO[]>;
    createCategory(_params: {
        organizationId: string;
        name: string;
        description?: string | null;
        sortOrder?: number;
    }): Promise<StoreCategoryDTO>;
    updateCategory(_params: {
        organizationId: string;
        categoryId: string;
        name?: string;
        description?: string | null;
        sortOrder?: number;
        isActive?: boolean;
    }): Promise<StoreCategoryDTO>;
    listProducts(params: {
        organizationId: string;
        search?: string;
        categoryId?: string;
        availabilityStatus?: string;
        includeInactive?: boolean;
    }): Promise<{
        products: DairyStoreProductDTO[];
        summary: StoreInventorySummaryDTO;
        categories: StoreCategoryDTO[];
    }>;
    getProductById(organizationId: string, productId: string): Promise<DairyStoreProductDTO>;
    createProduct(params: {
        organizationId: string;
        actorUserId: string;
        name: string;
        sku: string;
        description?: string | null;
        categoryId?: string | null;
        sellingPrice: number;
        unit: string;
        packSize?: string | null;
        openingStock?: number;
        lowStockThreshold?: number;
        availabilityStatus?: string;
        isActive?: boolean;
    }): Promise<DairyStoreProductDTO>;
    updateProduct(params: {
        organizationId: string;
        productId: string;
        actorUserId: string;
        name?: string;
        description?: string | null;
        categoryId?: string | null;
        unit?: string;
        packSize?: string | null;
        lowStockThreshold?: number;
        expectedVersion?: number;
    }): Promise<DairyStoreProductDTO>;
    updatePrice(params: {
        organizationId: string;
        productId: string;
        actorUserId: string;
        sellingPrice: number;
        expectedVersion?: number;
    }): Promise<DairyStoreProductDTO>;
    adjustStock(params: {
        organizationId: string;
        productId: string;
        actorUserId: string;
        mode: 'SET' | 'DELTA';
        quantity: number;
        expectedVersion: number;
        reason?: string | null;
    }): Promise<DairyStoreProductDTO>;
    updateAvailability(params: {
        organizationId: string;
        productId: string;
        actorUserId: string;
        availabilityStatus: string;
    }): Promise<DairyStoreProductDTO>;
    updateActiveStatus(params: {
        organizationId: string;
        productId: string;
        actorUserId: string;
        isActive: boolean;
    }): Promise<DairyStoreProductDTO>;
    uploadProductImage(params: {
        organizationId: string;
        productId: string;
        actorUserId: string;
        filename: string;
        mimeType: string;
        contentBase64: string;
    }): Promise<DairyStoreProductDTO>;
    getSignedImageBinary(params: {
        productId: string;
        token: string;
    }): Promise<{
        buffer: Buffer;
        mimeType: string;
        filename: string;
    }>;
    listStockMovements(organizationId: string, productId: string): Promise<StoreStockMovementDTO[]>;
}
export declare const dairyStoreService: DairyStoreService;
//# sourceMappingURL=DairyStoreService.d.ts.map