export interface BillingStatementRef {
    billId: string;
    storagePath?: string | null;
}
export interface DairyArtifactCleanupParams {
    dairyId: string;
    billingStatements?: BillingStatementRef[];
    extraStorageKeys?: string[];
    storageRoot?: string;
    skipSupabaseStorage?: boolean;
}
export interface DairyArtifactCleanupResult {
    localFilesRemoved: number;
    supabaseObjectsRemoved: number;
    warnings: string[];
}
export declare class DairyArtifactCleanupService {
    static cleanupDairyArtifacts(params: DairyArtifactCleanupParams): Promise<DairyArtifactCleanupResult>;
}
//# sourceMappingURL=DairyArtifactCleanupService.d.ts.map