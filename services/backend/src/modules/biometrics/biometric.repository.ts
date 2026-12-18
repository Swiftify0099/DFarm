// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// BIOMETRICS DATA REPOSITORY (STRICT TENANT POSTGRESQL ISOLATION)
// ==============================================================================

import type pg from 'pg';
import { FaceEnrollmentStatus, UserRole } from '@dfarm/shared-types';
import { AppError, BadRequestError, ForbiddenError } from '../../shared/errors/app-error.js';
import {
  tenantDbManager,
  TenantDatabaseUnavailableError,
  IDatabaseClient,
} from '../../infrastructure/database/TenantDatabaseManager.js';
import { ensureAuthorizedSuperAdminInTenantDb } from '../payments/tenant-payment-context.js';

const TENANT_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type TenantQueryable = {
  query<T extends pg.QueryResultRow = any>(text: string, params?: any[]): Promise<pg.QueryResult<T>>;
};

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

function mapModelRow(data: any) {
  return {
    id: data.id,
    modelName: data.model_name,
    modelVersion: data.model_version,
    embeddingDimension: data.embedding_dimension,
    similarityMetric: data.similarity_metric,
    recommendedThreshold: Number(data.recommended_threshold),
    modelArtifactChecksum: data.model_artifact_checksum || 'INVALID_EMPTY_HASH',
    preprocessingVersion: data.preprocessing_version || 'insightface-112x112-v1',
    modelLicense: data.model_license || 'Apache-2.0',
    isActive: data.is_active,
    calibrationStatus: data.calibration_status || 'NOT_CALIBRATED',
    createdAt: data.created_at,
  };
}

export class BiometricRepository {
  private static validateOrganizationId(organizationId?: string): string {
    const cleanOrgId = typeof organizationId === 'string' ? organizationId.trim() : '';
    if (!cleanOrgId) {
      throw new BadRequestError(
        'Concrete tenant organization ID is strictly required for biometric operations',
        'TENANT_CONTEXT_REQUIRED'
      );
    }
    if (tenantDbManager.isPlatformFederationDairy(cleanOrgId)) {
      throw new ForbiddenError(
        'Platform federation organization cannot be used for tenant-operational biometric access',
        'CONTROL_PLANE_TARGET_FORBIDDEN'
      );
    }
    if (!TENANT_UUID_REGEX.test(cleanOrgId)) {
      throw new BadRequestError(
        'Invalid tenant organization ID format for biometric operation',
        'INVALID_ORGANIZATION_ID'
      );
    }
    return cleanOrgId;
  }

  private static async getTenantDb(organizationId?: string): Promise<IDatabaseClient> {
    const cleanOrgId = this.validateOrganizationId(organizationId);
    const tenantDb = await tenantDbManager.getStrictTenantDb(cleanOrgId, {
      bypassCache: true,
      strictOperational: true,
    });
    if (!tenantDb || typeof tenantDb.query !== 'function' || typeof tenantDb.withTransaction !== 'function') {
      throw new TenantDatabaseUnavailableError(
        cleanOrgId,
        'UNAVAILABLE',
        'Strict tenant database client is unavailable'
      );
    }
    return tenantDb;
  }

  private static async resolveTenantExecutor(
    organizationId?: string,
    overrideClient?: unknown
  ): Promise<{
    organizationId: string;
    client: TenantQueryable;
    runInTx: <T>(fn: (tx: pg.PoolClient) => Promise<T>) => Promise<T>;
  }> {
    const cleanOrgId = this.validateOrganizationId(organizationId);
    if (overrideClient !== undefined && overrideClient !== null) {
      if (!tenantDbManager.isVerifiedTenantTransactionClient(overrideClient, cleanOrgId)) {
        throw new ForbiddenError(
          'Unverified override client rejected: biometric operations only accept verified tenant transaction clients',
          'UNVERIFIED_TENANT_CLIENT'
        );
      }
      return {
        organizationId: cleanOrgId,
        client: overrideClient,
        runInTx: (fn) => fn(overrideClient),
      };
    }

    const tenantDb = await this.getTenantDb(cleanOrgId);
    return {
      organizationId: cleanOrgId,
      client: tenantDb,
      runInTx: (fn) => tenantDb.withTransaction(fn),
    };
  }

  /**
   * Verify if active biometric consent is on file for customer.
   */
  public static async getActiveConsent(
    customerId: string,
    overrideClient?: unknown,
    organizationId?: string
  ): Promise<RawConsentRecord | null> {
    const { client } = await this.resolveTenantExecutor(organizationId, overrideClient);
    const res = await client.query(
      `SELECT *
       FROM customer_consent_records
       WHERE customer_id = $1
         AND consent_type = 'BIOMETRIC_FACE_ENROLLMENT'
         AND consent_granted = TRUE
         AND revoked_at IS NULL
       ORDER BY recorded_at DESC
       LIMIT 1;`,
      [customerId]
    );
    return (res.rows[0] as RawConsentRecord) || null;
  }

  /**
   * Record new customer biometric consent.
   */
  public static async recordConsent(
    customerId: string,
    officerId: string,
    consentTextVersion = 'v1.0.0',
    consentLanguage = 'mr',
    overrideClient?: unknown,
    organizationId?: string,
    actorRole?: string
  ): Promise<RawConsentRecord> {
    const { organizationId: cleanOrgId, runInTx } = await this.resolveTenantExecutor(
      organizationId,
      overrideClient
    );
    return runInTx(async (tx) => {
      if (actorRole === UserRole.SUPER_ADMIN) {
        await ensureAuthorizedSuperAdminInTenantDb(tx, cleanOrgId, {
          userId: officerId,
          role: UserRole.SUPER_ADMIN,
        });
      }
      const res = await tx.query(
        `INSERT INTO customer_consent_records (
           customer_id, consent_type, consent_granted, consent_text_version, consent_language, officer_id
         ) VALUES ($1, 'BIOMETRIC_FACE_ENROLLMENT', TRUE, $2, $3, $4)
         RETURNING *;`,
        [customerId, consentTextVersion, consentLanguage, officerId]
      );
      if (res.rows.length === 0) {
        throw new AppError('Failed to record biometric consent', 500, 'DATABASE_INSERT_ERROR');
      }
      return res.rows[0] as RawConsentRecord;
    });
  }

  /**
   * Fetch active face model version.
   */
  public static async getActiveModelVersion(overrideClient?: unknown, organizationId?: string) {
    const { client } = await this.resolveTenantExecutor(organizationId, overrideClient);
    const res = await client.query(
      `SELECT * FROM face_model_versions WHERE is_active = TRUE ORDER BY created_at DESC LIMIT 1;`
    );
    if (res.rows.length === 0) {
      return null;
    }
    return mapModelRow(res.rows[0]);
  }

  /**
   * Fetch face model version by ID.
   */
  public static async getModelVersionById(
    id: string,
    overrideClient?: unknown,
    organizationId?: string
  ) {
    const { client } = await this.resolveTenantExecutor(organizationId, overrideClient);
    const res = await client.query(
      `SELECT * FROM face_model_versions WHERE id = $1 LIMIT 1;`,
      [id]
    );
    if (res.rows.length === 0) {
      return null;
    }
    return mapModelRow(res.rows[0]);
  }

  /**
   * List all face model versions.
   */
  public static async listModelVersions(overrideClient?: unknown, organizationId?: string) {
    const { client } = await this.resolveTenantExecutor(organizationId, overrideClient);
    const res = await client.query(`SELECT * FROM face_model_versions ORDER BY created_at DESC;`);
    if (res.rows.length === 0) {
      return [];
    }
    return res.rows.map((d: any) => ({
      ...mapModelRow(d),
      modelArtifactChecksum: d.model_artifact_checksum || null,
    }));
  }

  /**
   * Get active face enrollment status for a customer.
   * STRICT SECURITY INVARIANT: DOES NOT RETURN ENCRYPTED BIOMETRIC VECTOR OR EMBEDDING!
   */
  public static async getActiveFaceEnrollmentStatus(
    customerId: string,
    overrideClient?: unknown,
    organizationId?: string
  ) {
    const { client } = await this.resolveTenantExecutor(organizationId, overrideClient);
    const res = await client.query(
      `SELECT
         fe.id,
         fe.customer_id,
         fe.model_version_id,
         fe.quality_score,
         fe.liveness_score,
         fe.status,
         fe.enrolled_at,
         fe.enrolled_by,
         fe.device_id,
         fe.encryption_key_reference,
         fmv.model_name,
         fmv.model_version
       FROM face_enrollments fe
       LEFT JOIN face_model_versions fmv ON fmv.id = fe.model_version_id
       WHERE fe.customer_id = $1
         AND fe.status = 'ACTIVE'
       LIMIT 1;`,
      [customerId]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      ...row,
      face_model_versions: {
        model_name: row.model_name,
        model_version: row.model_version,
      },
    };
  }

  /**
   * Save face enrollment template atomically.
   */
  public static async saveFaceEnrollment(
    params: SaveEnrollmentParams,
    overrideClient?: unknown
  ) {
    const { organizationId: cleanOrgId, runInTx } = await this.resolveTenantExecutor(
      params.organizationId,
      overrideClient
    );
    return runInTx(async (tx) => {
      if (params.actorRole === UserRole.SUPER_ADMIN) {
        await ensureAuthorizedSuperAdminInTenantDb(tx, cleanOrgId, {
          userId: params.enrolledBy,
          role: UserRole.SUPER_ADMIN,
        });
      }

      await tx.query(
        `UPDATE face_enrollments
         SET status = 'SUPERSEDED'
         WHERE customer_id = $1 AND model_version_id = $2 AND status = 'ACTIVE';`,
        [params.customerId, params.modelVersionId]
      );

      // Enforce business invariant: maximum 3 ACTIVE templates per customer ID across model versions
      const MAX_ACTIVE_TEMPLATES_PER_CUSTOMER = 3;
      const otherActiveRes = await tx.query(
        `SELECT id FROM face_enrollments
         WHERE customer_id = $1 AND status = 'ACTIVE'
         ORDER BY enrolled_at DESC;`,
        [params.customerId]
      );
      if (otherActiveRes.rows.length >= MAX_ACTIVE_TEMPLATES_PER_CUSTOMER) {
        const excessRows = otherActiveRes.rows.slice(MAX_ACTIVE_TEMPLATES_PER_CUSTOMER - 1);
        for (const oldRow of excessRows) {
          await tx.query(
            `UPDATE face_enrollments SET status = 'SUPERSEDED' WHERE id = $1;`,
            [oldRow.id]
          );
        }
      }

      const insRes = await tx.query(
        `INSERT INTO face_enrollments (
           customer_id, model_version_id, embedding_encrypted, embedding_iv,
           embedding_auth_tag, encryption_key_reference, quality_score, liveness_score,
           status, enrolled_by, device_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', $9, $10)
         RETURNING *;`,
        [
          params.customerId,
          params.modelVersionId,
          params.embeddingEncrypted,
          params.embeddingIv,
          params.embeddingAuthTag,
          params.encryptionKeyReference,
          params.qualityScore,
          params.livenessScore ?? null,
          params.enrolledBy,
          params.deviceId,
        ]
      );
      const enrollment = insRes.rows[0];

      await tx.query(
        `INSERT INTO biometric_retention_records (
           customer_id, face_enrollment_id, retention_policy_name, retention_status
         ) VALUES ($1, $2, 'POLICY_SUBJECT_TO_CONSENT', 'ACTIVE');`,
        [params.customerId, enrollment.id]
      );

      const custRes = await tx.query(
        `SELECT status, organization_id, primary_center_id, farmer_code
         FROM customers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [params.customerId, cleanOrgId]
      );
      const customer = custRes.rows[0];
      if (customer && (customer.status === 'PENDING_FACE_ENROLLMENT' || customer.status === 'DRAFT')) {
        const rfidRes = await tx.query(
          `SELECT id FROM rfid_card_assignments WHERE customer_id = $1 AND is_active = TRUE LIMIT 1;`,
          [params.customerId]
        );
        const hasRfid = rfidRes.rows.length > 0;
        const nextStatus = hasRfid ? 'ACTIVE' : 'PENDING_RFID_ASSIGNMENT';
        const regStatus = hasRfid ? 'COMPLETED' : 'IN_PROGRESS';

        await tx.query(
          `UPDATE customers SET status = $1, registration_status = $2, updated_at = NOW() WHERE id = $3 AND organization_id = $4;`,
          [nextStatus, regStatus, params.customerId, cleanOrgId]
        );

        await tx.query(
          `INSERT INTO customer_status_history (
             customer_id, previous_status, new_status, change_reason, changed_by
           ) VALUES ($1, $2, $3, $4, $5);`,
          [
            params.customerId,
            customer.status,
            nextStatus,
            hasRfid
              ? 'Registration completed: Both Face and RFID are enrolled.'
              : 'Face biometric template successfully enrolled and encrypted. Awaiting RFID assignment.',
            params.enrolledBy,
          ]
        );
      }

      return {
        enrollmentId: enrollment.id,
        customerId: params.customerId,
        modelVersionId: params.modelVersionId,
        qualityScore: params.qualityScore,
        livenessScore: params.livenessScore ?? null,
        status: 'ACTIVE' as FaceEnrollmentStatus,
        enrolledAt: enrollment.enrolled_at,
      };
    });
  }

  /**
   * Revoke face enrollment.
   */
  public static async revokeFaceEnrollment(
    params: RevokeEnrollmentParams,
    overrideClient?: unknown
  ) {
    const nextStatus = params.permanentErasure ? 'PERMANENTLY_ERASED' : 'REVOKED';
    const { organizationId: cleanOrgId, runInTx } = await this.resolveTenantExecutor(
      params.organizationId,
      overrideClient
    );
    return runInTx(async (tx) => {
      if (params.actorRole === UserRole.SUPER_ADMIN) {
        await ensureAuthorizedSuperAdminInTenantDb(tx, cleanOrgId, {
          userId: params.erasedBy,
          role: UserRole.SUPER_ADMIN,
        });
      }

      const erasedAt = new Date().toISOString();
      const revRes = params.permanentErasure
        ? await tx.query(
            `UPDATE face_enrollments
             SET status = $1, erased_at = NOW(), erased_by = $2, erasure_reason = $3,
                 embedding_encrypted = $4, embedding_iv = $5, embedding_auth_tag = $6
             WHERE customer_id = $7 AND status = 'ACTIVE'
             RETURNING id, erased_at;`,
            [nextStatus, params.erasedBy, params.reason, Buffer.alloc(0), Buffer.alloc(0), Buffer.alloc(0), params.customerId]
          )
        : await tx.query(
            `UPDATE face_enrollments
             SET status = $1, erased_at = NOW(), erased_by = $2, erasure_reason = $3
             WHERE customer_id = $4 AND status = 'ACTIVE'
             RETURNING id, erased_at;`,
            [nextStatus, params.erasedBy, params.reason, params.customerId]
          );

      await tx.query(
        `UPDATE customer_consent_records
         SET revoked_at = NOW(), revocation_reason = $1
         WHERE customer_id = $2 AND revoked_at IS NULL;`,
        [params.reason, params.customerId]
      );

      const enrollmentId = revRes.rows[0]?.id;
      if (enrollmentId) {
        await tx.query(
          `UPDATE biometric_retention_records
           SET retention_status = 'ERASED'
           WHERE face_enrollment_id = $1;`,
          [enrollmentId]
        );
      }

      return {
        customerId: params.customerId,
        status: nextStatus,
        revokedAt: revRes.rows[0]?.erased_at || erasedAt,
        permanentErasure: params.permanentErasure,
      };
    });
  }
}
