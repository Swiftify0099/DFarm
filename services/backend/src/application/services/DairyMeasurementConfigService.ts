import {
  DEFAULT_DAIRY_MEASUREMENT_CONFIG,
  DairyMeasurementConfigDTO,
  MeasurementConfigSource,
  derivePricingAxesMode,
  validateMeasurementConfigDefinition,
} from '@dfarm/shared-types';
import { tenantDbManager, TenantDatabaseUnavailableError, type IDatabaseClient } from '../../infrastructure/database/TenantDatabaseManager.js';
import { DomainValidationError } from '../../domain/errors/index.js';
import { AppError } from '../../shared/errors/app-error.js';
import { isMissingSchemaError, isPostgresConnectionError } from '../../shared/errors/postgres-error.js';
import { logger } from '../../shared/logger/index.js';

export interface ActiveMeasurementConfigDiagnostics {
  config: DairyMeasurementConfigDTO;
  source: MeasurementConfigSource;
  isSavedConfig: boolean;
  tenantFallbackReason: 'SCHEMA_NOT_READY' | 'DATABASE_UNAVAILABLE' | null;
}

type DbScope = 'TENANT' | 'CONTROL_PLANE';
type ClassifiedDbFailureKind =
  | 'TENANT_UNAVAILABLE'
  | 'SCHEMA_NOT_READY'
  | 'PERMISSION_DENIED'
  | 'CONNECTION_FAILURE'
  | 'OTHER';

function classifyMeasurementDbFailure(err: unknown): ClassifiedDbFailureKind {
  if (err instanceof TenantDatabaseUnavailableError) {
    return 'TENANT_UNAVAILABLE';
  }
  if (isMissingSchemaError(err)) {
    return 'SCHEMA_NOT_READY';
  }
  if ((err as any)?.code === '42501') {
    return 'PERMISSION_DENIED';
  }
  if (isPostgresConnectionError(err)) {
    return 'CONNECTION_FAILURE';
  }
  return 'OTHER';
}

function throwMeasurementDbError(
  kind: ClassifiedDbFailureKind,
  err: unknown,
  scope: DbScope,
  context: { missingInTenant?: boolean } = {}
): never {
  const pgCode = (err as any)?.code ? String((err as any).code) : undefined;
  if (kind === 'PERMISSION_DENIED') {
    throw new AppError(
      `Database permission denied while accessing dairy measurement configuration (${scope.toLowerCase()} scope).`,
      403,
      'MEASUREMENT_CONFIG_PERMISSION_DENIED',
      {
        status: 'DATABASE_UNAVAILABLE',
        scope,
        pgCode: pgCode || '42501',
      }
    );
  }
  if (kind === 'CONNECTION_FAILURE') {
    throw new AppError(
      `Database connection unavailable while accessing dairy measurement configuration (${scope.toLowerCase()} scope).`,
      503,
      'DATABASE_UNAVAILABLE',
      {
        status: 'DATABASE_UNAVAILABLE',
        scope,
        ...(pgCode ? { pgCode } : {}),
      }
    );
  }
  if (kind === 'SCHEMA_NOT_READY') {
    throw new AppError(
      'Dairy measurement configuration schema is not ready. Pending migration 058 must be applied.',
      503,
      'MEASUREMENT_CONFIG_SCHEMA_NOT_READY',
      {
        status: 'SCHEMA_NOT_READY',
        scope,
        expectedMigration: '058',
        missingInControlPlane: scope === 'CONTROL_PLANE',
        ...(context.missingInTenant !== undefined ? { missingInTenant: context.missingInTenant } : {}),
        ...(pgCode ? { pgCode } : {}),
      }
    );
  }
  throw err;
}

function mapRowToConfig(row: any, organizationId: string): DairyMeasurementConfigDTO {
  const fatEnabled = Boolean(row.fat_enabled ?? true);
  const snfEnabled = Boolean(row.snf_enabled ?? true);
  const degreeEnabled = Boolean(row.degree_enabled ?? false);
  const fatUsedForRate = Boolean(row.fat_used_for_rate ?? true);
  const snfUsedForRate = Boolean(row.snf_used_for_rate ?? snfEnabled);
  const degreeUsedForRate = Boolean(row.degree_used_for_rate ?? false);

  return {
    id: row.id,
    organizationId: row.organization_id || organizationId,
    centerId: row.center_id || null,
    versionNumber: Number(row.version_number || 1),
    isActive: Boolean(row.is_active),
    fatEnabled,
    fatRequired: Boolean(row.fat_required ?? fatEnabled),
    fatUsedForRate,
    snfEnabled,
    snfRequired: Boolean(row.snf_required ?? snfEnabled),
    snfUsedForRate,
    degreeEnabled,
    degreeRequired: Boolean(row.degree_required ?? false),
    degreeUsedForRate,
    degreeFieldMeaning: (row.degree_field_meaning || 'CLR_LACTOMETER_DEGREE') as 'CLR_LACTOMETER_DEGREE',
    degreeUnit: (row.degree_unit || 'CLR') as 'CLR',
    pricingAxesMode:
      row.pricing_axes_mode ||
      derivePricingAxesMode({
        fatUsedForRate,
        snfEnabled,
        snfUsedForRate,
        degreeEnabled,
        degreeUsedForRate,
      }),
    morningShiftStartHour: Number(row.morning_shift_start_hour ?? DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftStartHour),
    morningShiftEndHour: Number(row.morning_shift_end_hour ?? DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftEndHour),
    eveningShiftStartHour: Number(row.evening_shift_start_hour ?? DEFAULT_DAIRY_MEASUREMENT_CONFIG.eveningShiftStartHour ?? 16),
    eveningShiftEndHour: Number(row.evening_shift_end_hour ?? DEFAULT_DAIRY_MEASUREMENT_CONFIG.eveningShiftEndHour ?? 23),
    fatMin: row.fat_min !== null && row.fat_min !== undefined ? Number(row.fat_min) : null,
    fatMax: row.fat_max !== null && row.fat_max !== undefined ? Number(row.fat_max) : null,
    snfMin: row.snf_min !== null && row.snf_min !== undefined ? Number(row.snf_min) : null,
    snfMax: row.snf_max !== null && row.snf_max !== undefined ? Number(row.snf_max) : null,
    degreeMin: row.degree_min !== null && row.degree_min !== undefined ? Number(row.degree_min) : 15.0,
    degreeMax: row.degree_max !== null && row.degree_max !== undefined ? Number(row.degree_max) : 45.0,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at || undefined,
  };
}

export class DairyMeasurementConfigService {
  private async queryActiveConfigFromDb(
    dbClient: IDatabaseClient,
    organizationId: string,
    centerId?: string | null
  ): Promise<DairyMeasurementConfigDTO | null> {
    if (centerId) {
      const centerRes = await dbClient.query(
        `SELECT * FROM dairy_measurement_configs
         WHERE organization_id = $1 AND center_id = $2 AND is_active = TRUE
         ORDER BY version_number DESC, updated_at DESC
         LIMIT 1;`,
        [organizationId, centerId]
      );
      if (centerRes.rows.length > 0) {
        return mapRowToConfig(centerRes.rows[0], organizationId);
      }
    }

    const orgRes = await dbClient.query(
      `SELECT * FROM dairy_measurement_configs
       WHERE organization_id = $1 AND center_id IS NULL AND is_active = TRUE
       ORDER BY version_number DESC, updated_at DESC
       LIMIT 1;`,
      [organizationId]
    );
    if (orgRes.rows.length > 0) {
      return mapRowToConfig(orgRes.rows[0], organizationId);
    }
    return null;
  }

  /**
   * Resolves the active measurement & shift boundary config with explicit source diagnostics.
   * Differentiates ACTIVE_TENANT_CONFIG, ACTIVE_CONTROL_PLANE_CONFIG, PLATFORM_DEFAULT,
   * SCHEMA_NOT_READY (via 503 MEASUREMENT_CONFIG_SCHEMA_NOT_READY), and
   * DATABASE_UNAVAILABLE / permission errors (via 503/403 AppError).
   */
  public async getActiveConfigWithDiagnostics(
    organizationId: string,
    centerId?: string | null
  ): Promise<ActiveMeasurementConfigDiagnostics> {
    if (!organizationId || tenantDbManager.isPlatformFederationDairy(organizationId)) {
      const cfg: DairyMeasurementConfigDTO = {
        ...DEFAULT_DAIRY_MEASUREMENT_CONFIG,
        organizationId: organizationId || '',
        centerId: centerId || null,
        source: 'PLATFORM_DEFAULT',
        isSavedConfig: false,
      };
      return {
        config: cfg,
        source: 'PLATFORM_DEFAULT',
        isSavedConfig: false,
        tenantFallbackReason: null,
      };
    }

    let tenantFallbackReason: 'SCHEMA_NOT_READY' | 'DATABASE_UNAVAILABLE' | null = null;

    try {
      const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
      const found = await this.queryActiveConfigFromDb(tenantDb, organizationId, centerId);
      if (found) {
        const cfg: DairyMeasurementConfigDTO = {
          ...found,
          source: 'ACTIVE_TENANT_CONFIG',
          isSavedConfig: true,
        };
        return {
          config: cfg,
          source: 'ACTIVE_TENANT_CONFIG',
          isSavedConfig: true,
          tenantFallbackReason: null,
        };
      }
    } catch (err: unknown) {
      const kind = classifyMeasurementDbFailure(err);
      if (kind === 'TENANT_UNAVAILABLE') {
        tenantFallbackReason = 'DATABASE_UNAVAILABLE';
      } else if (kind === 'SCHEMA_NOT_READY') {
        tenantFallbackReason = 'SCHEMA_NOT_READY';
        logger.warn(
          { organizationId, centerId: centerId || null, pgCode: (err as any)?.code },
          'Tenant dairy_measurement_configs schema missing; falling back to control-plane DB'
        );
      } else {
        throwMeasurementDbError(kind, err, 'TENANT');
      }
    }

    try {
      const controlDb = tenantDbManager.getControlPlaneDb();
      const cpFound = await this.queryActiveConfigFromDb(controlDb, organizationId, centerId);
      if (cpFound) {
        const cfg: DairyMeasurementConfigDTO = {
          ...cpFound,
          source: 'ACTIVE_CONTROL_PLANE_CONFIG',
          isSavedConfig: true,
        };
        return {
          config: cfg,
          source: 'ACTIVE_CONTROL_PLANE_CONFIG',
          isSavedConfig: true,
          tenantFallbackReason,
        };
      }
    } catch (err: unknown) {
      const kind = classifyMeasurementDbFailure(err);
      throwMeasurementDbError(kind, err, 'CONTROL_PLANE', {
        missingInTenant: tenantFallbackReason === 'SCHEMA_NOT_READY',
      });
    }

    const defaultCfg: DairyMeasurementConfigDTO = {
      ...DEFAULT_DAIRY_MEASUREMENT_CONFIG,
      organizationId,
      centerId: centerId || null,
      source: 'PLATFORM_DEFAULT',
      isSavedConfig: false,
    };
    return {
      config: defaultCfg,
      source: 'PLATFORM_DEFAULT',
      isSavedConfig: false,
      tenantFallbackReason,
    };
  }

  /**
   * Resolves the active measurement & shift boundary config for a center (falling back to org-wide config,
   * control-plane config, then platform defaults).
   */
  public async getActiveConfig(
    organizationId: string,
    centerId?: string | null
  ): Promise<DairyMeasurementConfigDTO> {
    const result = await this.getActiveConfigWithDiagnostics(organizationId, centerId);
    return result.config;
  }

  public async getConfigById(
    organizationId: string,
    configId: string
  ): Promise<DairyMeasurementConfigDTO | null> {
    if (!organizationId || !configId || !configId.trim()) {
      return null;
    }
    const cleanId = configId.trim();
    if (!tenantDbManager.isPlatformFederationDairy(organizationId)) {
      try {
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const tRes = await tenantDb.query(
          `SELECT * FROM dairy_measurement_configs
           WHERE organization_id = $1 AND id = $2
           LIMIT 1;`,
          [organizationId, cleanId]
        );
        if (tRes.rows.length > 0) {
          return { ...mapRowToConfig(tRes.rows[0], organizationId), source: 'ACTIVE_TENANT_CONFIG', isSavedConfig: true };
        }
      } catch (err: unknown) {
        const kind = classifyMeasurementDbFailure(err);
        if (kind !== 'TENANT_UNAVAILABLE' && kind !== 'SCHEMA_NOT_READY') {
          throwMeasurementDbError(kind, err, 'TENANT');
        }
      }
    }
    try {
      const controlDb = tenantDbManager.getControlPlaneDb();
      const cRes = await controlDb.query(
        `SELECT * FROM dairy_measurement_configs
         WHERE organization_id = $1 AND id = $2
         LIMIT 1;`,
        [organizationId, cleanId]
      );
      if (cRes.rows.length > 0) {
        return { ...mapRowToConfig(cRes.rows[0], organizationId), source: 'ACTIVE_CONTROL_PLANE_CONFIG', isSavedConfig: true };
      }
    } catch (err: unknown) {
      const kind = classifyMeasurementDbFailure(err);
      throwMeasurementDbError(kind, err, 'CONTROL_PLANE');
    }
    return null;
  }

  public async getConfigByVersion(
    organizationId: string,
    versionNumber: number,
    centerId?: string | null
  ): Promise<DairyMeasurementConfigDTO | null> {
    if (!organizationId || !Number.isInteger(versionNumber) || versionNumber < 1) {
      return null;
    }
    if (!tenantDbManager.isPlatformFederationDairy(organizationId)) {
      try {
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        if (centerId) {
          const cRes = await tenantDb.query(
            `SELECT * FROM dairy_measurement_configs
             WHERE organization_id = $1 AND center_id = $2 AND version_number = $3
             LIMIT 1;`,
            [organizationId, centerId, versionNumber]
          );
          if (cRes.rows.length > 0) {
            return { ...mapRowToConfig(cRes.rows[0], organizationId), source: 'ACTIVE_TENANT_CONFIG', isSavedConfig: true };
          }
        }
        const oRes = await tenantDb.query(
          `SELECT * FROM dairy_measurement_configs
           WHERE organization_id = $1 AND center_id IS NULL AND version_number = $2
           LIMIT 1;`,
          [organizationId, versionNumber]
        );
        if (oRes.rows.length > 0) {
          return { ...mapRowToConfig(oRes.rows[0], organizationId), source: 'ACTIVE_TENANT_CONFIG', isSavedConfig: true };
        }
      } catch (err: unknown) {
        const kind = classifyMeasurementDbFailure(err);
        if (kind !== 'TENANT_UNAVAILABLE' && kind !== 'SCHEMA_NOT_READY') {
          throwMeasurementDbError(kind, err, 'TENANT');
        }
      }
    }
    try {
      const controlDb = tenantDbManager.getControlPlaneDb();
      if (centerId) {
        const ccRes = await controlDb.query(
          `SELECT * FROM dairy_measurement_configs
           WHERE organization_id = $1 AND center_id = $2 AND version_number = $3
           LIMIT 1;`,
          [organizationId, centerId, versionNumber]
        );
        if (ccRes.rows.length > 0) {
          return { ...mapRowToConfig(ccRes.rows[0], organizationId), source: 'ACTIVE_CONTROL_PLANE_CONFIG', isSavedConfig: true };
        }
      }
      const coRes = await controlDb.query(
        `SELECT * FROM dairy_measurement_configs
         WHERE organization_id = $1 AND center_id IS NULL AND version_number = $2
         LIMIT 1;`,
        [organizationId, versionNumber]
      );
      if (coRes.rows.length > 0) {
        return { ...mapRowToConfig(coRes.rows[0], organizationId), source: 'ACTIVE_CONTROL_PLANE_CONFIG', isSavedConfig: true };
      }
    } catch (err: unknown) {
      const kind = classifyMeasurementDbFailure(err);
      throwMeasurementDbError(kind, err, 'CONTROL_PLANE');
    }
    return null;
  }

  public async listConfigHistory(
    organizationId: string,
    centerId?: string | null
  ): Promise<DairyMeasurementConfigDTO[]> {
    const params: any[] = [organizationId];
    let sql = `SELECT * FROM dairy_measurement_configs WHERE organization_id = $1`;
    if (centerId) {
      params.push(centerId);
      sql += ` AND (center_id = $2 OR center_id IS NULL)`;
    }
    sql += ` ORDER BY version_number DESC, created_at DESC LIMIT 50;`;

    let missingInTenant = false;
    if (!tenantDbManager.isPlatformFederationDairy(organizationId)) {
      try {
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const res = await tenantDb.query(sql, params);
        if (res.rows.length > 0) {
          return res.rows.map((r: any) => ({
            ...mapRowToConfig(r, organizationId),
            source: 'ACTIVE_TENANT_CONFIG' as const,
            isSavedConfig: true,
          }));
        }
      } catch (err: unknown) {
        const kind = classifyMeasurementDbFailure(err);
        if (kind === 'TENANT_UNAVAILABLE') {
          // Expected fallback to control-plane when tenant DB is unavailable/unmapped
        } else if (kind === 'SCHEMA_NOT_READY') {
          missingInTenant = true;
          logger.warn(
            { organizationId, centerId: centerId || null, pgCode: (err as any)?.code },
            'Tenant dairy_measurement_configs schema missing during history lookup; falling back to control-plane DB'
          );
        } else {
          throwMeasurementDbError(kind, err, 'TENANT');
        }
      }
    }

    try {
      const controlDb = tenantDbManager.getControlPlaneDb();
      const cpRes = await controlDb.query(sql, params);
      return cpRes.rows.map((r: any) => ({
        ...mapRowToConfig(r, organizationId),
        source: 'ACTIVE_CONTROL_PLANE_CONFIG' as const,
        isSavedConfig: true,
      }));
    } catch (err: unknown) {
      const kind = classifyMeasurementDbFailure(err);
      throwMeasurementDbError(kind, err, 'CONTROL_PLANE', { missingInTenant });
    }
  }

  public buildValidatedCandidate(
    params: {
      organizationId: string;
      centerId?: string | null;
      fatEnabled?: boolean;
      fatRequired?: boolean;
      fatUsedForRate?: boolean;
      snfEnabled?: boolean;
      snfRequired?: boolean;
      snfUsedForRate?: boolean;
      degreeEnabled?: boolean;
      degreeRequired?: boolean;
      degreeUsedForRate?: boolean;
      morningShiftStartHour?: number;
      morningShiftEndHour?: number;
      eveningShiftStartHour?: number;
      eveningShiftEndHour?: number;
      fatMin?: number | null;
      fatMax?: number | null;
      snfMin?: number | null;
      snfMax?: number | null;
      degreeMin?: number | null;
      degreeMax?: number | null;
    },
    existingConfig?: DairyMeasurementConfigDTO | null
  ): DairyMeasurementConfigDTO {
    if (!params.organizationId) {
      throw new DomainValidationError('organizationId is required to save dairy measurement config.');
    }

    const baseSnfEnabled = params.snfEnabled ?? existingConfig?.snfEnabled ?? true;
    const baseDegreeEnabled = params.degreeEnabled ?? existingConfig?.degreeEnabled ?? false;

    const candidate: DairyMeasurementConfigDTO = {
      ...DEFAULT_DAIRY_MEASUREMENT_CONFIG,
      organizationId: params.organizationId,
      centerId: params.centerId || null,
      fatEnabled: params.fatEnabled ?? true,
      fatRequired: params.fatRequired ?? true,
      fatUsedForRate: params.fatUsedForRate ?? true,
      snfEnabled: baseSnfEnabled,
      snfRequired:
        params.snfRequired !== undefined
          ? params.snfRequired
          : params.snfEnabled === false
          ? false
          : existingConfig?.snfRequired ?? true,
      // Preserved strictly for backward-compatible DB column; pricing axes come from each category rate chart.
      snfUsedForRate: params.snfUsedForRate ?? baseSnfEnabled,
      degreeEnabled: baseDegreeEnabled,
      degreeRequired:
        params.degreeRequired !== undefined
          ? params.degreeRequired
          : params.degreeEnabled === false
          ? false
          : existingConfig?.degreeRequired ?? false,
      // Preserved strictly for backward-compatible DB column; pricing axes come from each category rate chart.
      degreeUsedForRate: params.degreeUsedForRate ?? baseDegreeEnabled,
      morningShiftStartHour:
        params.morningShiftStartHour ??
        existingConfig?.morningShiftStartHour ??
        DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftStartHour,
      morningShiftEndHour:
        params.morningShiftEndHour ??
        existingConfig?.morningShiftEndHour ??
        DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftEndHour,
      eveningShiftStartHour:
        params.eveningShiftStartHour ??
        existingConfig?.eveningShiftStartHour ??
        DEFAULT_DAIRY_MEASUREMENT_CONFIG.eveningShiftStartHour ??
        16,
      eveningShiftEndHour:
        params.eveningShiftEndHour ??
        existingConfig?.eveningShiftEndHour ??
        DEFAULT_DAIRY_MEASUREMENT_CONFIG.eveningShiftEndHour ??
        23,
      fatMin: params.fatMin !== undefined ? params.fatMin : existingConfig?.fatMin ?? null,
      fatMax: params.fatMax !== undefined ? params.fatMax : existingConfig?.fatMax ?? null,
      snfMin: params.snfMin !== undefined ? params.snfMin : existingConfig?.snfMin ?? null,
      snfMax: params.snfMax !== undefined ? params.snfMax : existingConfig?.snfMax ?? null,
      degreeMin: params.degreeMin !== undefined ? params.degreeMin : existingConfig?.degreeMin ?? 15.0,
      degreeMax: params.degreeMax !== undefined ? params.degreeMax : existingConfig?.degreeMax ?? 45.0,
      pricingAxesMode: 'FAT_SNF',
    };
    candidate.pricingAxesMode = derivePricingAxesMode(candidate);

    const validationErrors = validateMeasurementConfigDefinition(candidate);
    if (validationErrors.length > 0) {
      throw new DomainValidationError(validationErrors.join(' '), 'INVALID_MEASUREMENT_CONFIG');
    }
    return candidate;
  }

  public async persistConfigInTransaction(
    tx: any,
    candidate: DairyMeasurementConfigDTO,
    options: { updatedBy?: string | null; isControlPlane?: boolean; skipOrganizationUpdate?: boolean } = {}
  ): Promise<DairyMeasurementConfigDTO | null> {
    if (candidate.centerId) {
      const centerCheck = await tx.query(
        `SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [candidate.centerId, candidate.organizationId]
      );
      if (centerCheck.rows.length === 0) {
        if (options.isControlPlane) return null;
        throw new DomainValidationError('Target collection center does not belong to this dairy.');
      }
    }

    let validUpdatedBy: string | null = null;
    if (options.updatedBy) {
      const uRes = await tx.query(`SELECT id FROM users WHERE id = $1 LIMIT 1;`, [options.updatedBy]);
      if (uRes.rows.length > 0) validUpdatedBy = uRes.rows[0].id;
    }

    const centerFilter = candidate.centerId ? 'center_id = $2' : 'center_id IS NULL';
    const scopeParams = candidate.centerId
      ? [candidate.organizationId, candidate.centerId]
      : [candidate.organizationId];

    const maxVerRes = await tx.query(
      `SELECT COALESCE(MAX(version_number), 0)::int AS max_ver
       FROM dairy_measurement_configs
       WHERE organization_id = $1 AND ${centerFilter};`,
      scopeParams
    );
    const nextVersion = Number(maxVerRes.rows[0]?.max_ver || 0) + 1;

    await tx.query(
      `UPDATE dairy_measurement_configs
       SET is_active = FALSE, updated_at = NOW()
       WHERE organization_id = $1 AND ${centerFilter} AND is_active = TRUE;`,
      scopeParams
    );

    let ins;
    try {
      ins = await tx.query(
        `INSERT INTO dairy_measurement_configs (
           organization_id, center_id, version_number, is_active,
           fat_enabled, fat_required, fat_used_for_rate,
           snf_enabled, snf_required, snf_used_for_rate,
           degree_enabled, degree_required, degree_used_for_rate,
           degree_field_meaning, degree_unit, pricing_axes_mode,
           morning_shift_start_hour, morning_shift_end_hour,
           evening_shift_start_hour, evening_shift_end_hour,
           fat_min, fat_max, snf_min, snf_max, degree_min, degree_max, updated_by
         ) VALUES (
           $1, $2, $3, TRUE,
           $4, $5, $6,
           $7, $8, $9,
           $10, $11, $12,
           $13, $14, $15,
           $16, $17,
           $18, $19,
           $20, $21, $22, $23, $24, $25, $26
         )
         RETURNING *;`,
        [
          candidate.organizationId,
          candidate.centerId || null,
          nextVersion,
          candidate.fatEnabled,
          candidate.fatRequired,
          candidate.fatUsedForRate,
          candidate.snfEnabled,
          candidate.snfRequired,
          candidate.snfUsedForRate,
          candidate.degreeEnabled,
          candidate.degreeRequired,
          candidate.degreeUsedForRate,
          candidate.degreeFieldMeaning,
          candidate.degreeUnit,
          candidate.pricingAxesMode,
          candidate.morningShiftStartHour,
          candidate.morningShiftEndHour,
          candidate.eveningShiftStartHour ?? 16,
          candidate.eveningShiftEndHour ?? 23,
          candidate.fatMin,
          candidate.fatMax,
          candidate.snfMin,
          candidate.snfMax,
          candidate.degreeMin,
          candidate.degreeMax,
          validUpdatedBy,
        ]
      );
    } catch (insertErr: any) {
      if (insertErr?.code !== '42703') {
        throw insertErr;
      }
      ins = await tx.query(
        `INSERT INTO dairy_measurement_configs (
           organization_id, center_id, version_number, is_active,
           fat_enabled, fat_required, fat_used_for_rate,
           snf_enabled, snf_required, snf_used_for_rate,
           degree_enabled, degree_required, degree_used_for_rate,
           degree_field_meaning, degree_unit, pricing_axes_mode,
           morning_shift_start_hour, morning_shift_end_hour,
           fat_min, fat_max, snf_min, snf_max, degree_min, degree_max, updated_by
         ) VALUES (
           $1, $2, $3, TRUE,
           $4, $5, $6,
           $7, $8, $9,
           $10, $11, $12,
           $13, $14, $15,
           $16, $17,
           $18, $19, $20, $21, $22, $23, $24
         )
         RETURNING *;`,
        [
          candidate.organizationId,
          candidate.centerId || null,
          nextVersion,
          candidate.fatEnabled,
          candidate.fatRequired,
          candidate.fatUsedForRate,
          candidate.snfEnabled,
          candidate.snfRequired,
          candidate.snfUsedForRate,
          candidate.degreeEnabled,
          candidate.degreeRequired,
          candidate.degreeUsedForRate,
          candidate.degreeFieldMeaning,
          candidate.degreeUnit,
          candidate.pricingAxesMode,
          candidate.morningShiftStartHour,
          candidate.morningShiftEndHour,
          candidate.fatMin,
          candidate.fatMax,
          candidate.snfMin,
          candidate.snfMax,
          candidate.degreeMin,
          candidate.degreeMax,
          validUpdatedBy,
        ]
      );
    }

    if (options.isControlPlane && !candidate.centerId && !options.skipOrganizationUpdate) {
      try {
        await tx.query(
          `UPDATE organizations
           SET morning_shift_start_hour = $2,
               morning_shift_end_hour = $3,
               evening_shift_start_hour = $4,
               evening_shift_end_hour = $5,
               updated_at = NOW()
           WHERE id = $1;`,
          [
            candidate.organizationId,
            candidate.morningShiftStartHour,
            candidate.morningShiftEndHour,
            candidate.eveningShiftStartHour ?? 16,
            candidate.eveningShiftEndHour ?? 23,
          ]
        );
      } catch (orgUpdErr: any) {
        if (orgUpdErr?.code !== '42703') {
          throw orgUpdErr;
        }
        await tx.query(
          `UPDATE organizations
           SET morning_shift_start_hour = $2,
               morning_shift_end_hour = $3,
               updated_at = NOW()
           WHERE id = $1;`,
          [candidate.organizationId, candidate.morningShiftStartHour, candidate.morningShiftEndHour]
        );
      }
    }

    return mapRowToConfig(ins.rows[0], candidate.organizationId);
  }

  public async upsertConfig(params: {
    organizationId: string;
    centerId?: string | null;
    fatEnabled?: boolean;
    fatRequired?: boolean;
    fatUsedForRate?: boolean;
    snfEnabled?: boolean;
    snfRequired?: boolean;
    snfUsedForRate?: boolean;
    degreeEnabled?: boolean;
    degreeRequired?: boolean;
    degreeUsedForRate?: boolean;
    morningShiftStartHour?: number;
    morningShiftEndHour?: number;
    eveningShiftStartHour?: number;
    eveningShiftEndHour?: number;
    fatMin?: number | null;
    fatMax?: number | null;
    snfMin?: number | null;
    snfMax?: number | null;
    degreeMin?: number | null;
    degreeMax?: number | null;
    updatedBy?: string | null;
  }): Promise<DairyMeasurementConfigDTO> {
    let existingConfig: DairyMeasurementConfigDTO | null = null;
    try {
      const diag = await this.getActiveConfigWithDiagnostics(params.organizationId, params.centerId || null);
      if (diag.config.isSavedConfig) {
        existingConfig = diag.config;
      }
    } catch {
      existingConfig = null;
    }
    const candidate = this.buildValidatedCandidate(params, existingConfig);

    let savedConfig: DairyMeasurementConfigDTO | null = null;
    let missingInTenant = false;
    if (!tenantDbManager.isPlatformFederationDairy(params.organizationId)) {
      try {
        const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
        const persisted = await tenantDb.withTransaction((tx) =>
          this.persistConfigInTransaction(tx, candidate, { updatedBy: params.updatedBy, isControlPlane: false })
        );
        if (persisted) {
          savedConfig = { ...persisted, source: 'ACTIVE_TENANT_CONFIG', isSavedConfig: true };
        }
      } catch (err: unknown) {
        const kind = classifyMeasurementDbFailure(err);
        if (kind === 'TENANT_UNAVAILABLE') {
          // Fall back to control-plane DB
        } else if (kind === 'SCHEMA_NOT_READY') {
          missingInTenant = true;
          logger.warn(
            { organizationId: params.organizationId, centerId: params.centerId || null, pgCode: (err as any)?.code },
            'Tenant dairy_measurement_configs schema missing during upsert; falling back to control-plane DB'
          );
        } else {
          throwMeasurementDbError(kind, err, 'TENANT');
        }
      }
    }

    const controlDb = tenantDbManager.getControlPlaneDb();
    try {
      const cpSaved = await controlDb.withTransaction((tx) =>
        this.persistConfigInTransaction(tx, candidate, { updatedBy: params.updatedBy, isControlPlane: true })
      );
      if (!savedConfig && cpSaved) {
        savedConfig = { ...cpSaved, source: 'ACTIVE_CONTROL_PLANE_CONFIG', isSavedConfig: true };
      }
    } catch (cpErr: unknown) {
      if (!savedConfig) {
        const kind = classifyMeasurementDbFailure(cpErr);
        throwMeasurementDbError(kind, cpErr, 'CONTROL_PLANE', { missingInTenant });
      }
    }

    if (!savedConfig) {
      throw new DomainValidationError('Failed to persist dairy measurement configuration.');
    }

    return savedConfig;
  }
}

export const dairyMeasurementConfigService = new DairyMeasurementConfigService();
