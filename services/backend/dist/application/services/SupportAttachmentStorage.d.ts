export declare const ALLOWED_SUPPORT_ATTACHMENT_MIMES: Set<string>;
export declare const MAX_SUPPORT_ATTACHMENT_BYTES: number;
export interface StoredAttachmentResult {
    storageKey: string;
    originalFilename: string;
    mimeType: string;
    byteSize: number;
    checksumSha256: string;
    validationState: 'VALIDATED' | 'QUARANTINED' | 'REJECTED';
    validationReason: string | null;
}
export declare function sanitizeSupportFilename(filename: string): string;
export declare class SupportAttachmentStorage {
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
    static storeAttachment(params: {
        organizationId: string;
        ticketId: string;
        filename: string;
        mimeType: string;
        contentBase64: string;
    }): Promise<StoredAttachmentResult>;
    static createSignedDownloadToken(params: {
        attachmentId: string;
        organizationId: string;
        ticketId: string;
        actorId: string;
        expiresInSeconds?: number;
    }): {
        token: string;
        expiresAt: string;
    };
    static verifySignedDownloadToken(token: string, expected: {
        attachmentId: string;
        organizationId: string;
        ticketId: string;
    }): void;
    static getAttachmentBuffer(storageKey: string): Promise<Buffer | null>;
    static createExternalSignedUrl(storageKey: string, expiresInSeconds?: number): Promise<string | null>;
}
//# sourceMappingURL=SupportAttachmentStorage.d.ts.map