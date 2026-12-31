import { type CentralInventoryLocationDTO, type CentralStoreProductDTO, type StoreCategoryDTO, type StoreInventorySummaryDTO, type StoreStockMovementDTO } from '@dfarm/shared-types';
export declare class CentralStoreService {
    private ensureSeeds;
    private recordAudit;
    listLocations(): Promise<CentralInventoryLocationDTO[]>;
    listCategories(): Promise<StoreCategoryDTO[]>;
    createCategory(params: {
        name: string;
        description?: string | null;
        sortOrder?: number;
        actorUserId: string;
        actorRole: string;
    }): Promise<StoreCategoryDTO>;
    updateCategory(params: {
        categoryId: string;
        name?: string;
        description?: string | null;
        sortOrder?: number;
        isActive?: boolean;
        actorUserId: string;
        actorRole: string;
    }): Promise<StoreCategoryDTO>;
    uploadCategoryImage(params: {
        categoryId: string;
        actorUserId: string;
        actorRole: string;
        filename: string;
        mimeType: string;
        contentBase64: string;
    }): Promise<StoreCategoryDTO>;
    getSignedCategoryImageBinary(params: {
        categoryId: string;
        token: string;
    }): Promise<{
        buffer: Buffer;
        mimeType: string;
        filename: string;
    }>;
    listProducts(params: {
        search?: string;
        categoryId?: string;
        availabilityStatus?: string;
        visibilityStatus?: string;
        includeInactive?: boolean;
    }): Promise<{
        products: CentralStoreProductDTO[];
        summary: StoreInventorySummaryDTO;
        categories: StoreCategoryDTO[];
        locations: CentralInventoryLocationDTO[];
    }>;
    getProductById(productId: string): Promise<CentralStoreProductDTO>;
    createProduct(params: {
        actorUserId: string;
        actorRole: string;
        name: string;
        sku: string;
        description?: string | null;
        categoryId?: string | null;
        locationId?: string | null;
        sellingPrice: number;
        unit: string;
        packSize?: string | null;
        openingStock?: number;
        lowStockThreshold?: number;
        availabilityStatus?: string;
        visibilityStatus?: string;
        isActive?: boolean;
    }): Promise<CentralStoreProductDTO>;
    updateProduct(params: {
        productId: string;
        actorUserId: string;
        actorRole: string;
        name?: string;
        description?: string | null;
        categoryId?: string | null;
        unit?: string;
        packSize?: string | null;
        lowStockThreshold?: number;
        expectedVersion?: number;
    }): Promise<CentralStoreProductDTO>;
    updatePrice(params: {
        productId: string;
        actorUserId: string;
        actorRole: string;
        sellingPrice: number;
        expectedVersion?: number;
    }): Promise<CentralStoreProductDTO>;
    adjustStock(params: {
        productId: string;
        actorUserId: string;
        actorRole: string;
        mode: 'SET' | 'DELTA';
        quantity: number;
        expectedVersion: number;
        reason?: string | null;
    }): Promise<CentralStoreProductDTO>;
    updateAvailability(params: {
        productId: string;
        actorUserId: string;
        actorRole: string;
        availabilityStatus: string;
    }): Promise<CentralStoreProductDTO>;
    updateVisibility(params: {
        productId: string;
        actorUserId: string;
        actorRole: string;
        visibilityStatus: string;
    }): Promise<CentralStoreProductDTO>;
    updateActiveStatus(params: {
        productId: string;
        actorUserId: string;
        actorRole: string;
        isActive: boolean;
    }): Promise<CentralStoreProductDTO>;
    uploadProductImage(params: {
        productId: string;
        actorUserId: string;
        actorRole: string;
        filename: string;
        mimeType: string;
        contentBase64: string;
    }): Promise<CentralStoreProductDTO>;
    getSignedImageBinary(params: {
        productId: string;
        token: string;
    }): Promise<{
        buffer: Buffer;
        mimeType: string;
        filename: string;
    }>;
    listStockMovements(productId: string): Promise<StoreStockMovementDTO[]>;
}
export declare const centralStoreService: CentralStoreService;
//# sourceMappingURL=CentralStoreService.d.ts.map