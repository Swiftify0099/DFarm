import {
  DEFAULT_SNF_FORMULA_CONFIG,
  SnfFormulaConfigDTO,
} from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { DomainValidationError } from '../../domain/errors/index.js';

function mapRowToSnfFormula(row: any, organizationId: string): SnfFormulaConfigDTO {
  return {
    id: row.id,
    organizationId: row.organization_id || organizationId,
    centerId: row.center_id || null,
    formulaName: row.formula_name || DEFAULT_SNF_FORMULA_CONFIG.formulaName,
    clrDivisor: Number(row.clr_divisor || DEFAULT_SNF_FORMULA_CONFIG.clrDivisor),
    fatCoefficient: Number(row.fat_coefficient ?? DEFAULT_SNF_FORMULA_CONFIG.fatCoefficient),
    constantOffset: Number(row.constant_offset ?? DEFAULT_SNF_FORMULA_CONFIG.constantOffset),
    referenceTempC: Number(row.reference_temp_c ?? DEFAULT_SNF_FORMULA_CONFIG.referenceTempC),
    tempCorrectionPerC: Number(row.temp_correction_per_c ?? DEFAULT_SNF_FORMULA_CONFIG.tempCorrectionPerC),
    enableTempCorrection: Boolean(row.enable_temp_correction),
    minValidClr: Number(row.min_valid_clr ?? DEFAULT_SNF_FORMULA_CONFIG.minValidClr),
    maxValidClr: Number(row.max_valid_clr ?? DEFAULT_SNF_FORMULA_CONFIG.maxValidClr),
    versionNumber: Number(row.version_number || 1),
    isActive: Boolean(row.is_active),
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at || undefined,
  };
}

export class SnfFormulaService {
  /**
   * Returns active SNF derivation config for center (falling back to org-wide config, then IS 10083 standard).
   */
  public async getActiveFormula(organizationId: string, centerId?: string | null): Promise<SnfFormulaConfigDTO> {
    if (!organizationId || tenantDbManager.isPlatformFederationDairy(organizationId)) {
      return {
        ...DEFAULT_SNF_FORMULA_CONFIG,
        organizationId: organizationId || '',
        centerId: centerId || null,
      };
    }

    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    if (centerId) {
      const centerRes = await tenantDb.query(
        `SELECT * FROM snf_formula_configs
         WHERE organization_id = $1 AND center_id = $2 AND is_active = TRUE
         ORDER BY version_number DESC, updated_at DESC
         LIMIT 1;`,
        [organizationId, centerId]
      );
      if (centerRes.rows.length > 0) {
        return mapRowToSnfFormula(centerRes.rows[0], organizationId);
      }
    }

    const orgRes = await tenantDb.query(
      `SELECT * FROM snf_formula_configs
       WHERE organization_id = $1 AND center_id IS NULL AND is_active = TRUE
       ORDER BY version_number DESC, updated_at DESC
       LIMIT 1;`,
      [organizationId]
    );
    if (orgRes.rows.length > 0) {
      return mapRowToSnfFormula(orgRes.rows[0], organizationId);
    }

    return {
      ...DEFAULT_SNF_FORMULA_CONFIG,
      organizationId,
      centerId: centerId || null,
    };
  }

  public async listFormulaHistory(organizationId: string, centerId?: string | null): Promise<SnfFormulaConfigDTO[]> {
    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    let sql = `SELECT * FROM snf_formula_configs WHERE organization_id = $1`;
    if (centerId) {
      params.push(centerId);
      sql += ` AND (center_id = $2 OR center_id IS NULL)`;
    }
    sql += ` ORDER BY version_number DESC, created_at DESC LIMIT 50;`;
    const res = await tenantDb.query(sql, params);
    return res.rows.map((r: any) => mapRowToSnfFormula(r, organizationId));
  }

  public async upsertFormula(params: {
    organizationId: string;
    centerId?: string | null;
    formulaName: string;
    clrDivisor: number;
    fatCoefficient: number;
    constantOffset: number;
    referenceTempC: number;
    tempCorrectionPerC: number;
    enableTempCorrection: boolean;
    minValidClr: number;
    maxValidClr: number;
    updatedBy?: string | null;
  }): Promise<SnfFormulaConfigDTO> {
    if (!params.organizationId) {
      throw new DomainValidationError('organizationId is required to save SNF formula config.');
    }
    if (params.minValidClr >= params.maxValidClr) {
      throw new DomainValidationError('minValidClr must be strictly less than maxValidClr.');
    }

    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const saved = await tenantDb.withTransaction(async (tx) => {
      if (params.centerId) {
        const centerCheck = await tx.query(
          `SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
          [params.centerId, params.organizationId]
        );
        if (centerCheck.rows.length === 0) {
          throw new DomainValidationError('Target collection center does not belong to this dairy.');
        }
      }

      let validUpdatedBy: string | null = null;
      if (params.updatedBy) {
        const uRes = await tx.query(
          `SELECT id FROM users WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
          [params.updatedBy, params.organizationId]
        );
        if (uRes.rows.length > 0) validUpdatedBy = uRes.rows[0].id;
      }

      const centerFilter = params.centerId ? 'center_id = $2' : 'center_id IS NULL';
      const scopeParams = params.centerId
        ? [params.organizationId, params.centerId]
        : [params.organizationId];

      const maxVerRes = await tx.query(
        `SELECT COALESCE(MAX(version_number), 0)::int AS max_ver
         FROM snf_formula_configs
         WHERE organization_id = $1 AND ${centerFilter};`,
        scopeParams
      );
      const nextVersion = Number(maxVerRes.rows[0]?.max_ver || 0) + 1;

      await tx.query(
        `UPDATE snf_formula_configs
         SET is_active = FALSE, updated_at = NOW()
         WHERE organization_id = $1 AND ${centerFilter} AND is_active = TRUE;`,
        scopeParams
      );

      const ins = await tx.query(
        `INSERT INTO snf_formula_configs (
           organization_id, center_id, formula_name, clr_divisor, fat_coefficient,
           constant_offset, reference_temp_c, temp_correction_per_c, enable_temp_correction,
           min_valid_clr, max_valid_clr, version_number, is_active, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, TRUE, $13)
         RETURNING *;`,
        [
          params.organizationId,
          params.centerId || null,
          params.formulaName,
          params.clrDivisor,
          params.fatCoefficient,
          params.constantOffset,
          params.referenceTempC,
          params.tempCorrectionPerC,
          params.enableTempCorrection,
          params.minValidClr,
          params.maxValidClr,
          nextVersion,
          validUpdatedBy,
        ]
      );
      return ins.rows[0];
    });

    return mapRowToSnfFormula(saved, params.organizationId);
  }
}

export const snfFormulaService = new SnfFormulaService();
