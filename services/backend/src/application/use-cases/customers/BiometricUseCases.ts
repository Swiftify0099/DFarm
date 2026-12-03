import { IBiometricEncryptor, ICustomerRepository } from '../../ports/index.js';
import { CustomerNotFoundError, DomainError, DomainValidationError } from '../../../domain/errors/index.js';
import { tenantDbManager } from '../../../infrastructure/database/TenantDatabaseManager.js';

export class GetFaceTemplatesUseCase {
  public async execute(params: { organizationId: string; centerId?: string }) {
    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    let sql = `
      SELECT 
        fe.id,
        fe.customer_id,
        fe.model_version_id,
        fe.enrolled_at,
        c.primary_center_id AS center_id,
        c.updated_at AS customer_updated_at,
        c.farmer_code,
        c.full_name,
        c.global_customer_id,
        encode(fe.embedding_encrypted, 'base64') AS encrypted_data,
        encode(fe.embedding_iv, 'base64') AS iv,
        encode(fe.embedding_auth_tag, 'base64') AS auth_tag,
        fe.encryption_key_reference,
        fmv.model_name,
        fmv.model_version,
        fmv.embedding_dimension,
        fmv.similarity_metric,
        fmv.recommended_threshold
      FROM face_enrollments fe
      JOIN customers c ON c.id = fe.customer_id
      JOIN face_model_versions fmv ON fmv.id = fe.model_version_id
      WHERE fe.status = 'ACTIVE' 
        AND c.is_deleted = FALSE 
        AND c.status = 'ACTIVE'
        AND c.registration_status = 'APPROVED'
        AND c.organization_id = $1
    `;
    const queryParams: any[] = [params.organizationId];

    if (params.centerId) {
      sql += ` AND c.primary_center_id = $2`;
      queryParams.push(params.centerId);
    }

    const result = await tenantDb.query(sql, queryParams);

    return result.rows.map((r: any) => ({
      templateId: r.id,
      customerId: r.customer_id,
      globalCustomerId: r.global_customer_id,
      centerId: r.center_id || null,
      farmerCode: r.farmer_code,
      fullName: r.full_name,
      modelName: r.model_name,
      modelVersion: r.model_version,
      modelVersionId: r.model_version_id,
      dimension: Number(r.embedding_dimension || 128),
      metric: r.similarity_metric || 'COSINE',
      threshold: Number(r.recommended_threshold || 0.363),
      enrollmentStatus: 'ACTIVE',
      updatedAt: (r.enrolled_at || r.customer_updated_at || new Date()).toISOString?.() || String(r.enrolled_at || ''),
      encryptedPayload: {
        encryptedData: r.encrypted_data,
        iv: r.iv,
        authTag: r.auth_tag,
        keyReference: r.encryption_key_reference,
      },
    }));
  }
}

export class UpdateCustomerBiometricsUseCase {
  constructor(
    private readonly customerRepo: ICustomerRepository,
    private readonly encryptor: IBiometricEncryptor
  ) {}

  public async execute(params: {
    customerId: string;
    organizationId?: string;
    embedding: number[];
    modelVersion?: string;
    qualityScore?: number;
    sampleCount?: number;
    deviceId?: string;
    authorizedBy?: string;
  }) {
    const customer = await this.customerRepo.findById(params.customerId, params.organizationId);
    if (!customer) {
      throw new CustomerNotFoundError(params.customerId);
    }

    const modelVersion = params.modelVersion || 'sface_int8_2021dec';
    const tenantDb = await tenantDbManager.getStrictTenantDb(customer.organizationId);

    // Resolve active configured model from persisted tenant DB registry (never fabricate or sentinel-fallback)
    let modelRes;
    try {
      modelRes = await tenantDb.query(
        `SELECT id, embedding_dimension FROM face_model_versions WHERE model_version = $1 AND is_active = TRUE LIMIT 1;`,
        [modelVersion]
      );
    } catch (err: any) {
      throw new DomainError(
        `Biometric model registry query failed: ${err?.message || 'database unavailable'}`,
        'BIOMETRIC_MODEL_DB_UNAVAILABLE',
        503
      );
    }

    if (modelRes.rows.length === 0) {
      throw new DomainError(
        `Configured active biometric model version '${modelVersion}' is not registered in tenant database.`,
        'BIOMETRIC_MODEL_NOT_CONFIGURED',
        503
      );
    }

    const modelId: string = modelRes.rows[0].id;
    const expectedDim: number = Number(modelRes.rows[0].embedding_dimension);
    if (!Number.isInteger(expectedDim) || expectedDim <= 0) {
      throw new DomainError(
        `Biometric model '${modelVersion}' has invalid embedding dimension metadata.`,
        'BIOMETRIC_MODEL_INVALID',
        500
      );
    }

    if (params.embedding.length !== expectedDim) {
      throw new DomainValidationError(
        `Biometric vector dimension mismatch: expected ${expectedDim} for ${modelVersion}, received ${params.embedding.length}`
      );
    }

    if (
      params.qualityScore !== undefined &&
      (typeof params.qualityScore !== 'number' ||
        !Number.isFinite(params.qualityScore) ||
        params.qualityScore < 0.5 ||
        params.qualityScore > 1.0)
    ) {
      throw new DomainValidationError(
        'Biometric quality confidence score must be a finite number between 0.5 and 1.0.',
        'LOW_BIOMETRIC_QUALITY'
      );
    }

    // Encrypt with AES-256-GCM + AAD (always bind to canonical customer.id)
    const encrypted = this.encryptor.encrypt128DimEmbedding(
      params.embedding,
      customer.id,
      modelId
    );

    await this.customerRepo.updateFaceEnrollment(
      customer.id,
      modelVersion,
      JSON.stringify(encrypted),
      customer.organizationId,
      {
        qualityScore: params.qualityScore,
        deviceId: params.deviceId,
        authorizedBy: params.authorizedBy,
      }
    );

    return {
      success: true,
      customerId: customer.id,
      modelVersion,
      qualityScore:
        params.qualityScore !== undefined ? Number(params.qualityScore.toFixed(3)) : undefined,
      status: 'ENROLLED',
      enrolledAt: new Date().toISOString(),
    };
  }
}
