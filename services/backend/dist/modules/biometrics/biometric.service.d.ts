import { FaceEnrollmentRequestPayload, FaceStatusResponse, FaceRevocationRequestPayload, FaceEnrollmentStatus, LivenessClassification } from '@dfarm/shared-types';
import { AuthContext } from '../../middleware/authenticate.js';
export declare class BiometricService {
    private static normalizeOrgId;
    private static resolveAuthorizedOrganizationId;
    /**
     * Enroll customer face biometric template.
     */
    static enrollCustomerFace(customerId: string, payload: FaceEnrollmentRequestPayload, authContext: AuthContext, selectedOrganizationId?: string): Promise<{
        enrollmentId: string;
        customerId: string;
        modelVersionId: string;
        qualityScore: number;
        livenessScore: number | null;
        livenessClassification: LivenessClassification;
        status: FaceEnrollmentStatus;
        enrolledAt: string;
    }>;
    /**
     * Get customer face status metadata.
     * STRICT PRIVACY INVARIANT: NEVER returns encrypted biometric template or vectors!
     */
    static getCustomerFaceStatus(customerId: string, authContext: AuthContext, selectedOrganizationId?: string): Promise<FaceStatusResponse>;
    /**
     * Revoke face enrollment for customer.
     */
    static revokeCustomerFace(customerId: string, payload: FaceRevocationRequestPayload, authContext: AuthContext, selectedOrganizationId?: string): Promise<{
        customerId: string;
        status: string;
        revokedAt: any;
        permanentErasure: boolean;
    }>;
    /**
     * List all registered face model versions.
     */
    static listModels(authContext?: AuthContext, selectedOrganizationId?: string): Promise<{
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
}
//# sourceMappingURL=biometric.service.d.ts.map