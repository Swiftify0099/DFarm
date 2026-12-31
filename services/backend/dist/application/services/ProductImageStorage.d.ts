export declare const ALLOWED_PRODUCT_IMAGE_MIMES: Set<string>;
export declare const MAX_PRODUCT_IMAGE_BYTES: number;
export type ProductImageScope = 'DAIRY_STORE' | 'DFARM_STORE' | 'CENTRAL_CATEGORY';
export interface StoredProductImageResult {
    storageKey: string;
    originalFilename: string;
    mimeType: string;
    byteSize: number;
    checksumSha256: string;
    provider: 'supabase' | 'local';
}
export declare function sanitizeProductImageFilename(filename: string): string;
export declare class ProductImageStorage {
    private static readonly BUCKET_NAME;
    private static readonly LOCAL_ROOT;
    static validateAndDecodeBase64(params: {
        filename: string;
        mimeType: string;
        contentBase64: string;
    }): {
        safeName: string;
        cleanMime: string;
        buffer: Buffer;
        sha256: string;
    };
    static storeProductImage(params: {
        scope: ProductImageScope;
        organizationId?: string | null;
        productId: string;
        filename: string;
        mimeType: string;
        contentBase64: string;
    }): Promise<StoredProductImageResult>;
    static readProductImage(storageKey: string): Promise<Buffer>;
    static createSignedImageToken(params: {
        scope: ProductImageScope;
        productId: string;
        organizationId?: string | null;
        storageKey: string;
        expiresInSeconds?: number;
    }): {
        token: string;
        expiresAt: string;
    };
    static verifySignedImageToken(token: string, expectedScope: ProductImageScope, expectedProductId: string, currentStorageKey: string, expectedOrganizationId?: string | null): boolean;
    static buildSignedImagePath(params: {
        scope: ProductImageScope;
        productId: string;
        organizationId?: string | null;
        storageKey: string | null | undefined;
    }): string | null;
}
//# sourceMappingURL=ProductImageStorage.d.ts.map