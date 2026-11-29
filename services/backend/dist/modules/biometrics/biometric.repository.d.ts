import { FaceEnrollmentStatus } from '@dfarm/shared-types';
export interface RawConsentRecord {
    id: string;
    customer_id: string;
    consent_type: string;
    consent_granted: boolean;
    consent_text_version: string;
    consent_language: string;
    officer_id: string;
    recorded_at: string;
    revoked_at: string | null;
    revocation_reason: string | null;
}
export interface SaveEnrollmentParams {
    customerId: string;
    organizationId?: string;
    modelVersionId: string;
    embeddingEncrypted: Buffer;
    embeddingIv: Buffer;
    embeddingAuthTag: Buffer;
    encryptionKeyReference: string;
    qualityScore: number;
    livenessScore?: number | null;
    enrolledBy: string;
    actorRole?: string;
    deviceId: string;
}
export interface RevokeEnrollmentParams {
    customerId: string;
    organizationId?: string;
    erasedBy: string;
    actorRole?: string;
    reason: string;
    permanentErasure: boolean;
}
export declare class BiometricRepository {
    private static validateOrganizationId;
    private static getTenantDb;
    private static resolveTenantExecutor;
    /**
     * Verify if active biometric consent is on file for customer.
     */
    static getActiveConsent(customerId: string, overrideClient?: unknown, organizationId?: string): Promise<RawConsentRecord | null>;
    /**
     * Record new customer biometric consent.
     */
    static recordConsent(customerId: string, officerId: string, consentTextVersion?: string, consentLanguage?: string, overrideClient?: unknown, organizationId?: string, actorRole?: string): Promise<RawConsentRecord>;
    /**
     * Fetch active face model version.
     */
    static getActiveModelVersion(overrideClient?: unknown, organizationId?: string): Promise<{
        id: any;
        modelName: any;
        modelVersion: any;
        embeddingDimension: any;
        similarityMetric: any;
        recommendedThreshold: number;
        modelArtifactChecksum: any;
        preprocessingVersion: any;
        modelLicense: any;
        isActive: any;
        calibrationStatus: any;
        createdAt: any;
    } | null>;
    /**
     * Fetch face model version by ID.
     */
    static getModelVersionById(id: string, overrideClient?: unknown, organizationId?: string): Promise<{
        id: any;
        modelName: any;
        modelVersion: any;
        embeddingDimension: any;
        similarityMetric: any;
        recommendedThreshold: number;
        modelArtifactChecksum: any;
        preprocessingVersion: any;
        modelLicense: any;
        isActive: any;
        calibrationStatus: any;
        createdAt: any;
    } | null>;
    /**
     * List all face model versions.
     */
    static listModelVersions(overrideClient?: unknown, organizationId?: string): Promise<{
        modelArtifactChecksum: any;
        id: any;
        modelName: any;
        modelVersion: any;
        embeddingDimension: any;
        similarityMetric: any;
        recommendedThreshold: number;
        preprocessingVersion: any;
        modelLicense: any;
        isActive: any;
        calibrationStatus: any;
        createdAt: any;
    }[]>;
    /**
     * Get active face enrollment status for a customer.
     * STRICT SECURITY INVARIANT: DOES NOT RETURN ENCRYPTED BIOMETRIC VECTOR OR EMBEDDING!
     */
    static getActiveFaceEnrollmentStatus(customerId: string, overrideClient?: unknown, organizationId?: string): Promise<any>;
    /**
     * Save face enrollment template atomically.
     */
    static saveFaceEnrollment(params: SaveEnrollmentParams, overrideClient?: unknown): Promise<{
        enrollmentId: any;
        customerId: string;
        modelVersionId: string;
        qualityScore: number;
        livenessScore: number | null;
        status: FaceEnrollmentStatus;
        enrolledAt: any;
    }>;
    /**
     * Revoke face enrollment.
     */
    static revokeFaceEnrollment(params: RevokeEnrollmentParams, overrideClient?: unknown): Promise<{
        customerId: string;
        status: string;
        revokedAt: any;
        permanentErasure: boolean;
    }>;
}
//# sourceMappingURL=biometric.repository.d.ts.map