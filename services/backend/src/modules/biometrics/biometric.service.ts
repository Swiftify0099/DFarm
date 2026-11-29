// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// BIOMETRICS BUSINESS SERVICE (ENROLLMENT, REVOCATION, QUALITY & STATUS)
// ==============================================================================

import {
  FaceEnrollmentRequestPayload,
  FaceStatusResponse,
  FaceRevocationRequestPayload,
  FaceEnrollmentStatus,
  LivenessClassification,
  UserRole,
} from '@dfarm/shared-types';
import { BiometricRepository } from './biometric.repository.js';
import { CustomerRepository } from '../customers/customer.repository.js';
import {
  BadRequestError,
  NotFoundError,
  ForbiddenError,
  UnauthorizedError,
} from '../../shared/errors/app-error.js';
import { AuthContext } from '../../middleware/authenticate.js';
import { FaceQualityEngine } from '../../biometric/quality.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { hasPermission } from '../../presentation/middleware/authorize.js';

const STAFF_BIOMETRIC_MUTATION_ROLES = new Set<string>([
  UserRole.SUPER_ADMIN,
  UserRole.DAIRY_OWNER,
  UserRole.DAIRY_ADMIN,
  'PRIMARY_DAIRY_ADMIN',
  UserRole.CENTER_MANAGER,
  UserRole.REGISTRATION_OFFICER,
]);

export class BiometricService {
  private static normalizeOrgId(value?: string | null): string {
    return typeof value === 'string' ? value.trim() : '';
  }

  private static resolveAuthorizedOrganizationId(
    authContext?: AuthContext,
    selectedOrganizationId?: string
  ): string {
    if (!authContext || !authContext.userId) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }

    const authOrgId = this.normalizeOrgId(authContext.organizationId);
    const selectedOrgId = this.normalizeOrgId(selectedOrganizationId);
    const role = String(authContext.role || '').trim().toUpperCase();

    if (authContext.actorType === 'CUSTOMER' || role === UserRole.FARMER_CUSTOMER || role === 'GUEST_FARMER') {
      if (!authOrgId) {
        throw new ForbiddenError(
          'Customer actor is missing authorized dairy organization context.',
          'MISSING_TENANT_MEMBERSHIP'
        );
      }
      if (tenantDbManager.isPlatformFederationDairy(authOrgId)) {
        throw new ForbiddenError(
          'Platform federation context cannot be used for customer biometric operations.',
          'CONTROL_PLANE_TARGET_FORBIDDEN'
        );
      }
      if (selectedOrgId && selectedOrgId.toLowerCase() !== authOrgId.toLowerCase()) {
        throw new ForbiddenError(
          'Cross-organization biometric access is prohibited.',
          'ORGANIZATION_MISMATCH'
        );
      }
      return authOrgId;
    }

    if (role === 'PLATFORM_OPERATOR') {
      throw new ForbiddenError(
        'PLATFORM_OPERATOR lacks tenant biometric operational authority.',
        'FORBIDDEN_PLATFORM_ROLE'
      );
    }

    if (role === UserRole.SUPER_ADMIN) {
      if (authContext.actorType !== 'STAFF' || !hasPermission(role, 'biometrics:manage')) {
        throw new ForbiddenError(
          'Explicit platform SUPER_ADMIN authorization is required for tenant biometric access.',
          'FORBIDDEN_PLATFORM_ROLE'
        );
      }
      if (selectedOrgId) {
        if (tenantDbManager.isPlatformFederationDairy(selectedOrgId)) {
          throw new ForbiddenError(
            'Platform federation organization cannot be targeted for biometric operations.',
            'CONTROL_PLANE_TARGET_FORBIDDEN'
          );
        }
        return selectedOrgId;
      }
      if (!authOrgId || tenantDbManager.isPlatformFederationDairy(authOrgId)) {
        throw new BadRequestError(
          'SUPER_ADMIN must explicitly select a concrete dairy organization.',
          'SUPER_ADMIN_TARGET_ORG_REQUIRED'
        );
      }
      return authOrgId;
    }

    if (authContext.actorType !== 'STAFF') {
      throw new ForbiddenError('Invalid actor type for biometric operation.', 'FORBIDDEN');
    }
    if (!authOrgId) {
      throw new ForbiddenError(
        'Staff actor is missing authorized dairy organization context.',
        'MISSING_TENANT_AUTHORITY'
      );
    }
    if (tenantDbManager.isPlatformFederationDairy(authOrgId)) {
      throw new ForbiddenError(
        'Platform federation organization cannot be targeted for staff biometric operations.',
        'CONTROL_PLANE_TARGET_FORBIDDEN'
      );
    }
    if (selectedOrgId && selectedOrgId.toLowerCase() !== authOrgId.toLowerCase()) {
      throw new ForbiddenError(
        'Cannot access biometric records for another organization.',
        'ORGANIZATION_MISMATCH'
      );
    }
    return authOrgId;
  }

  /**
   * Enroll customer face biometric template.
   */
  public static async enrollCustomerFace(
    customerId: string,
    payload: FaceEnrollmentRequestPayload,
    authContext: AuthContext,
    selectedOrganizationId?: string
  ): Promise<{
    enrollmentId: string;
    customerId: string;
    modelVersionId: string;
    qualityScore: number;
    livenessScore: number | null;
    livenessClassification: LivenessClassification;
    status: FaceEnrollmentStatus;
    enrolledAt: string;
  }> {
    const role = String(authContext?.role || '').trim().toUpperCase();
    if (authContext?.actorType === 'CUSTOMER' || role === UserRole.FARMER_CUSTOMER || role === 'GUEST_FARMER') {
      throw new ForbiddenError(
        'Customers are not permitted to invoke staff face enrollment endpoint directly.',
        'FORBIDDEN_CUSTOMER_OPERATION'
      );
    }

    const targetOrganizationId = this.resolveAuthorizedOrganizationId(authContext, selectedOrganizationId);

    if (!STAFF_BIOMETRIC_MUTATION_ROLES.has(role)) {
      throw new ForbiddenError(
        `Role '${authContext.role}' is not permitted to enroll customer biometric templates.`,
        'FORBIDDEN'
      );
    }

    // 1. Verify Customer Existence strictly inside authorized tenant DB
    const customer = await CustomerRepository.getCustomerById(
      customerId,
      undefined,
      targetOrganizationId
    );
    if (!customer) {
      throw new NotFoundError(`Customer with ID ${customerId} not found`, 'CUSTOMER_NOT_FOUND');
    }

    const customerOrgId = this.normalizeOrgId(customer.organizationId);
    if (!customerOrgId || customerOrgId.toLowerCase() !== targetOrganizationId.toLowerCase()) {
      throw new ForbiddenError(
        'Cannot enroll biometric template for customer belonging to another organization.',
        'ORGANIZATION_MISMATCH'
      );
    }

    if (customer.isDeleted) {
      throw new BadRequestError(
        'Cannot enroll biometric face template for a soft-deleted customer. Customer must be restored first.',
        'CUSTOMER_SOFT_DELETED'
      );
    }

    const validEnrollmentStatuses = ['DRAFT', 'PENDING_FACE_ENROLLMENT', 'ACTIVE'];
    if (!validEnrollmentStatuses.includes(customer.status)) {
      throw new BadRequestError(
        `Cannot enroll biometric face template for customer with status '${customer.status}'. Customer must be DRAFT, PENDING_FACE_ENROLLMENT, or ACTIVE.`,
        'CUSTOMER_INVALID_STATUS_FOR_ENROLLMENT'
      );
    }

    // 2. Explicit Biometric Consent Verification
    const activeConsent = await BiometricRepository.getActiveConsent(
      customerId,
      undefined,
      targetOrganizationId
    );

    if (!activeConsent) {
      if (payload.officerConsentConfirmation) {
        // Record consent synchronously with Registration Officer's attestation
        await BiometricRepository.recordConsent(
          customerId,
          authContext.userId,
          'v1.0.0',
          'mr',
          undefined,
          targetOrganizationId,
          role
        );
      } else {
        throw new ForbiddenError(
          'Customer has not granted active biometric consent, or consent has been revoked. Enrollment prohibited by law.',
          'BIOMETRIC_CONSENT_MISSING'
        );
      }
    }

    // 3. Model Version Validation
    const model = await BiometricRepository.getModelVersionById(
      payload.modelVersionId,
      undefined,
      targetOrganizationId
    );
    if (!model) {
      throw new NotFoundError(
        `Face model version ${payload.modelVersionId} does not exist in registry.`,
        'MODEL_VERSION_NOT_FOUND'
      );
    }
    if (!model.isActive) {
      throw new BadRequestError(
        `Face model version ${model.modelName} ${model.modelVersion} is inactive. Templates cannot be enrolled with deprecated models.`,
        'MODEL_VERSION_INACTIVE'
      );
    }

    // 4. Quality Score Validation
    if (payload.qualityScore < FaceQualityEngine.MIN_OVERALL_QUALITY_THRESHOLD) {
      throw new BadRequestError(
        `Quality score (${payload.qualityScore.toFixed(3)}) is below minimum enrollment threshold (${FaceQualityEngine.MIN_OVERALL_QUALITY_THRESHOLD}). Capture quality must be improved.`,
        'QUALITY_SCORE_TOO_LOW'
      );
    }

    // 5. Encrypted Template Binary Envelope Validation
    const template = payload.encryptedTemplate;
    const iv = Buffer.from(template.ivBase64, 'base64');
    const authTag = Buffer.from(template.authTagBase64, 'base64');
    const ciphertext = Buffer.from(template.ciphertextBase64, 'base64');

    if (iv.length !== 12) {
      throw new BadRequestError(
        `Invalid IV length: expected 12 bytes for AES-256-GCM, received ${iv.length} bytes.`,
        'INVALID_IV_LENGTH'
      );
    }
    if (authTag.length !== 16) {
      throw new BadRequestError(
        `Invalid Auth Tag length: expected 16 bytes for AES-256-GCM, received ${authTag.length} bytes.`,
        'INVALID_AUTH_TAG_LENGTH'
      );
    }
    const expectedBytes = model.embeddingDimension * 4;
    if (ciphertext.length !== expectedBytes) {
      throw new BadRequestError(
        `Invalid ciphertext size: expected ${expectedBytes} bytes for ${model.embeddingDimension}D embedding, received ${ciphertext.length} bytes.`,
        'INVALID_CIPHERTEXT_SIZE'
      );
    }

    // 6. Persist to Database atomically
    const saved = await BiometricRepository.saveFaceEnrollment({
      customerId,
      organizationId: targetOrganizationId,
      modelVersionId: payload.modelVersionId,
      embeddingEncrypted: ciphertext,
      embeddingIv: iv,
      embeddingAuthTag: authTag,
      encryptionKeyReference: template.keyReference,
      qualityScore: payload.qualityScore,
      livenessScore: payload.livenessScore ?? null,
      enrolledBy: authContext.userId,
      actorRole: role,
      deviceId: payload.deviceId,
    });

    return {
      enrollmentId: saved.enrollmentId,
      customerId: saved.customerId,
      modelVersionId: saved.modelVersionId,
      qualityScore: saved.qualityScore,
      livenessScore: saved.livenessScore !== undefined ? saved.livenessScore : null,
      livenessClassification: payload.livenessClassification,
      status: saved.status,
      enrolledAt: saved.enrolledAt,
    };
  }

  /**
   * Get customer face status metadata.
   * STRICT PRIVACY INVARIANT: NEVER returns encrypted biometric template or vectors!
   */
  public static async getCustomerFaceStatus(
    customerId: string,
    authContext: AuthContext,
    selectedOrganizationId?: string
  ): Promise<FaceStatusResponse> {
    const role = String(authContext?.role || '').trim().toUpperCase();
    const isCustomer =
      authContext?.actorType === 'CUSTOMER' || role === UserRole.FARMER_CUSTOMER || role === 'GUEST_FARMER';

    if (isCustomer) {
      const authenticatedCustomerId =
        this.normalizeOrgId(authContext.customerProfile?.customerId) || this.normalizeOrgId(authContext.userId);
      if (
        !customerId ||
        !authenticatedCustomerId ||
        authContext.userId !== customerId ||
        (authContext.customerProfile?.customerId && authContext.customerProfile.customerId !== customerId)
      ) {
        throw new ForbiddenError(
          'Customers may only view their own biometric enrollment status.',
          'FORBIDDEN_CUSTOMER_ACCESS'
        );
      }
    }

    const targetOrganizationId = this.resolveAuthorizedOrganizationId(authContext, selectedOrganizationId);

    const customer = await CustomerRepository.getCustomerById(
      customerId,
      undefined,
      targetOrganizationId
    );
    if (!customer) {
      throw new NotFoundError(`Customer with ID ${customerId} not found`, 'CUSTOMER_NOT_FOUND');
    }

    const customerOrgId = this.normalizeOrgId(customer.organizationId);
    if (!customerOrgId || customerOrgId.toLowerCase() !== targetOrganizationId.toLowerCase()) {
      throw new ForbiddenError(
        'Cannot inspect biometric status for customer belonging to another organization.',
        'ORGANIZATION_MISMATCH'
      );
    }

    if (isCustomer && customer.id !== customerId) {
      throw new ForbiddenError(
        'Customers may only view their own biometric enrollment status.',
        'FORBIDDEN_CUSTOMER_ACCESS'
      );
    }

    const consent = await BiometricRepository.getActiveConsent(
      customerId,
      undefined,
      targetOrganizationId
    );
    const enrollment = await BiometricRepository.getActiveFaceEnrollmentStatus(
      customerId,
      undefined,
      targetOrganizationId
    );

    if (!enrollment) {
      return {
        customerId,
        hasEnrolledFace: false,
        consentActive: consent !== null,
      };
    }

    return {
      customerId,
      hasEnrolledFace: true,
      enrollmentId: enrollment.id,
      modelName: (enrollment.face_model_versions as any)?.model_name || 'MobileFaceNet-ArcFace',
      modelVersion: (enrollment.face_model_versions as any)?.model_version || 'v1.0.0',
      qualityScore: Number(enrollment.quality_score),
      livenessScore: enrollment.liveness_score ? Number(enrollment.liveness_score) : null,
      status: enrollment.status as FaceEnrollmentStatus,
      enrolledAt: enrollment.enrolled_at,
      retentionPolicy: 'POLICY_SUBJECT_TO_CONSENT',
      consentActive: consent !== null,
    };
  }

  /**
   * Revoke face enrollment for customer.
   */
  public static async revokeCustomerFace(
    customerId: string,
    payload: FaceRevocationRequestPayload,
    authContext: AuthContext,
    selectedOrganizationId?: string
  ) {
    const role = String(authContext?.role || '').trim().toUpperCase();
    if (authContext?.actorType === 'CUSTOMER' || role === UserRole.FARMER_CUSTOMER || role === 'GUEST_FARMER') {
      throw new ForbiddenError(
        'Customers are not permitted to invoke staff face revocation endpoint directly.',
        'FORBIDDEN_CUSTOMER_OPERATION'
      );
    }

    const targetOrganizationId = this.resolveAuthorizedOrganizationId(authContext, selectedOrganizationId);

    if (!STAFF_BIOMETRIC_MUTATION_ROLES.has(role)) {
      throw new ForbiddenError(
        `Role '${authContext.role}' is not permitted to revoke customer biometric templates.`,
        'FORBIDDEN'
      );
    }

    const customer = await CustomerRepository.getCustomerById(
      customerId,
      undefined,
      targetOrganizationId
    );
    if (!customer) {
      throw new NotFoundError(`Customer with ID ${customerId} not found`, 'CUSTOMER_NOT_FOUND');
    }

    const customerOrgId = this.normalizeOrgId(customer.organizationId);
    if (!customerOrgId || customerOrgId.toLowerCase() !== targetOrganizationId.toLowerCase()) {
      throw new ForbiddenError(
        'Cannot revoke biometric template for customer belonging to another organization.',
        'ORGANIZATION_MISMATCH'
      );
    }

    return BiometricRepository.revokeFaceEnrollment({
      customerId,
      organizationId: targetOrganizationId,
      erasedBy: authContext.userId,
      actorRole: role,
      reason: payload.reason,
      permanentErasure: payload.permanentErasure ?? false,
    });
  }

  /**
   * List all registered face model versions.
   */
  public static async listModels(authContext?: AuthContext, selectedOrganizationId?: string) {
    const targetOrganizationId = this.resolveAuthorizedOrganizationId(authContext, selectedOrganizationId);
    return BiometricRepository.listModelVersions(undefined, targetOrganizationId);
  }
}
