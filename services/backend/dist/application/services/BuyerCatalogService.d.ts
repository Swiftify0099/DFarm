import { type BuyerCatalogItemDTO, type BuyerHomeCatalogDTO, type StoreCategoryDTO } from '@dfarm/shared-types';
export declare class BuyerCatalogService {
    private getDairyMeta;
    listDairyMilkItems(organizationId: string, dairyName?: string): Promise<BuyerCatalogItemDTO[]>;
    listDairyStoreSection(organizationId: string, options?: {
        requireEnabled?: boolean;
        dairyMeta?: {
            id: string;
            name: string;
            hasOwnShop: boolean;
            status: string;
        };
    }): Promise<{
        enabled: boolean;
        categories: StoreCategoryDTO[];
        products: BuyerCatalogItemDTO[];
    }>;
    listCentralStoreSection(): Promise<{
        enabled: true;
        sellerName: 'DFarm Central Store';
        categories: StoreCategoryDTO[];
        products: BuyerCatalogItemDTO[];
    }>;
    getHomeCatalog(organizationId: string): Promise<BuyerHomeCatalogDTO>;
    searchCatalog(params: {
        organizationId: string;
        query?: string;
        store?: string;
        category?: string;
        milkCategory?: string;
    }): Promise<{
        items: BuyerCatalogItemDTO[];
        total: number;
        dairyHasOwnShop: boolean;
        deliveryNotice: string;
    }>;
    getProductDetail(params: {
        organizationId: string;
        ownershipType: string;
        productId: string;
    }): Promise<BuyerCatalogItemDTO>;
    /**
     * Read-only cart refresh: validates current prices & availability without creating orders or mutating stock.
     */
    refreshCartItems(params: {
        organizationId: string;
        items: {
            ownershipType: string;
            productId: string;
            expectedUnitPrice?: number;
        }[];
    }): Promise<{
        results: {
            ownershipType: string;
            productId: string;
            found: boolean;
            item: BuyerCatalogItemDTO | null;
            priceChanged: boolean;
            unavailableReason: string | null;
        }[];
        deliveryNotice: string;
        refreshedAt: string;
        sellerCartExpiryMinutes: {
            DAIRY: number | null;
            DFARM_STORE: number | null;
        };
    }>;
}
export declare const buyerCatalogService: BuyerCatalogService;
//# sourceMappingURL=BuyerCatalogService.d.ts.map