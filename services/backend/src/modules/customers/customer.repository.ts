import type pg from 'pg';
import { MilkCategory, CustomerStatus } from '@dfarm/shared-types';
import { AppError, BadRequestError, ForbiddenError } from '../../shared/errors/app-error.js';
import {
  tenantDbManager,
  TenantDatabaseUnavailableError,
  type IDatabaseClient,
} from '../../infrastructure/database/TenantDatabaseManager.js';
import type {
  CreateCustomerParams,
  UpdateCustomerParams,
  CustomerQueryFilter,
  PaginatedCustomersResult,
  CustomerProfile,
  CustomerAddress,
} from './customer.types.js';

const TENANT_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RawCustomerRow {
  id: string;
  organization_id: string;
  primary_center_id: string;
  farmer_code: string;
  full_name: string;
  normalized_mobile_number: string;
  status: string;
  registration_status: string;
  bank_name?: string | null;
  bank_account_number?: string | null;
  bank_ifsc_code?: string | null;
  bank_account_holder_name?: string | null;
  is_deleted: boolean;
  deleted_at?: string | null;
  deletion_reason?: string | null;
  created_at: string;
  updated_at: string;
  customer_addresses?: CustomerAddress[] | CustomerAddress | null;
  customer_milk_categories?: Array<{ milk_category: string; is_authorized: boolean }> | null;
}

function mapRowToProfile(row: RawCustomerRow): CustomerProfile {
  let address: CustomerAddress | null = null;
  if (Array.isArray(row.customer_addresses) && row.customer_addresses.length > 0) {
    const rawAddr = row.customer_addresses[0];
    if (rawAddr) {
      address = {
        village: rawAddr.village,
        hamletArea: rawAddr.hamletArea,
        talukaSubdistrict: rawAddr.talukaSubdistrict,
        district: rawAddr.district,
        state: rawAddr.state,
        postalCode: rawAddr.postalCode,
      };
    }
  } else if (row.customer_addresses && !Array.isArray(row.customer_addresses)) {
    const rawAddr = row.customer_addresses;
    address = {
      village: rawAddr.village,
      hamletArea: rawAddr.hamletArea,
      talukaSubdistrict: rawAddr.talukaSubdistrict,
      district: rawAddr.district,
      state: rawAddr.state,
      postalCode: rawAddr.postalCode,
    };
  }

  const permittedCategories: MilkCategory[] = [];
  if (Array.isArray(row.customer_milk_categories)) {
    for (const item of row.customer_milk_categories) {
      if (item.is_authorized && (item.milk_category === 'COW' || item.milk_category === 'BUFFALO')) {
        permittedCategories.push(item.milk_category as MilkCategory);
      }
    }
  }

  return {
    id: row.id,
    organizationId: row.organization_id,
    primaryCenterId: row.primary_center_id,
    farmerCode: row.farmer_code,
    fullName: row.full_name,
    normalizedMobileNumber: row.normalized_mobile_number,
    status: row.status as CustomerStatus,
    registrationStatus: row.registration_status,
    bankName: row.bank_name,
    bankAccountNumber: row.bank_account_number,
    bankIfscCode: row.bank_ifsc_code,
    bankAccountHolderName: row.bank_account_holder_name,
    isDeleted: row.is_deleted,
    deletedAt: row.deleted_at,
    deletionReason: row.deletion_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    permittedCategories,
    address,
  };
}

export class CustomerRepository {
  private static validateOrganizationId(organizationId?: string): string {
    const cleanOrgId = typeof organizationId === 'string' ? organizationId.trim() : '';
    if (!cleanOrgId) {
      throw new BadRequestError(
        'Concrete tenant organization ID is strictly required for customer operations',
        'TENANT_CONTEXT_REQUIRED'
      );
    }
    if (tenantDbManager.isPlatformFederationDairy(cleanOrgId)) {
      throw new ForbiddenError(
        'Platform federation organization cannot be used for tenant-operational customer access',
        'CONTROL_PLANE_TARGET_FORBIDDEN'
      );
    }
    if (!TENANT_UUID_REGEX.test(cleanOrgId)) {
      throw new BadRequestError(
        'Invalid tenant organization ID format for customer operation',
        'INVALID_ORGANIZATION_ID'
      );
    }
    return cleanOrgId;
  }

  private static async getTenantDb(
    organizationId?: string,
    overrideClient?: unknown
  ): Promise<{ organizationId: string; client: Pick<IDatabaseClient, 'query'> }> {
    const cleanOrgId = this.validateOrganizationId(organizationId);
    if (overrideClient !== undefined && overrideClient !== null) {
      if (!tenantDbManager.isVerifiedTenantTransactionClient(overrideClient, cleanOrgId)) {
        throw new ForbiddenError(
          'Unverified override client rejected: customer operations only accept verified tenant transaction clients',
          'UNVERIFIED_TENANT_CLIENT'
        );
      }
      return { organizationId: cleanOrgId, client: overrideClient };
    }
    const tenantDb = await tenantDbManager.getStrictTenantDb(cleanOrgId, {
      bypassCache: true,
      strictOperational: true,
    });
    if (!tenantDb || typeof tenantDb.query !== 'function') {
      throw new TenantDatabaseUnavailableError(
        cleanOrgId,
        'UNAVAILABLE',
        'Strict tenant database client is unavailable'
      );
    }
    return { organizationId: cleanOrgId, client: tenantDb };
  }

  private static async executeSql<T extends pg.QueryResultRow = any>(
    sql: string,
    params: unknown[],
    organizationId?: string,
    overrideClient?: unknown
  ): Promise<pg.QueryResult<T>> {
    const { client } = await this.getTenantDb(organizationId, overrideClient);
    return client.query<T>(sql, params as any[]);
  }

  public static async createCustomerAtomic(
    params: CreateCustomerParams,
    overrideClient?: unknown
  ): Promise<CustomerProfile> {
    const cleanOrgId = this.validateOrganizationId(params.organizationId);
    const addressJson = params.address
      ? JSON.stringify({
          village: params.address.village || 'Village',
          hamlet_area: params.address.hamletArea || null,
          taluka_subdistrict: params.address.talukaSubdistrict || 'Taluka',
          district: params.address.district || 'District',
          state: params.address.state || 'Maharashtra',
          postal_code: params.address.postalCode || '416001',
        })
      : null;

    try {
      const res = await this.executeSql(
        `SELECT public.register_customer($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10) AS customer;`,
        [
          cleanOrgId,
          params.primaryCenterId,
          params.farmerCode || null,
          params.fullName.trim(),
          params.normalizedMobileNumber.trim(),
          params.permittedCategories,
          params.registeredBy,
          params.deviceId || 'BACKEND_API',
          addressJson,
          null,
        ],
        cleanOrgId,
        overrideClient
      );

      const created = res.rows[0].customer;
      const customerId = created.id;

      if (params.bankName || params.bankAccountNumber || params.bankIfscCode || params.bankAccountHolderName) {
        await this.executeSql(
          `UPDATE customers
           SET bank_name = $1, bank_account_number = $2, bank_ifsc_code = $3, bank_account_holder_name = $4
           WHERE id = $5 AND organization_id = $6;`,
          [
            params.bankName || null,
            params.bankAccountNumber || null,
            params.bankIfscCode || null,
            params.bankAccountHolderName || null,
            customerId,
            cleanOrgId,
          ],
          cleanOrgId,
          overrideClient
        );
      }

      const fullProfile = await this.findById(customerId, cleanOrgId, overrideClient);
      if (!fullProfile) {
        throw new AppError('Customer was created but could not be retrieved', 500);
      }
      return fullProfile;
    } catch (err: unknown) {
      const error = err as { code?: string; message?: string };
      if (error.code === '23505') {
        throw new AppError(
          `Customer with mobile number ${params.normalizedMobileNumber} already exists in this organization`,
          409,
          'DUPLICATE_MOBILE_NUMBER'
        );
      }
      throw err;
    }
  }

  public static async getCustomerById(
    customerId: string,
    overrideClient?: unknown,
    organizationId?: string
  ): Promise<CustomerProfile | null> {
    const cleanOrgId = this.validateOrganizationId(organizationId);
    return this.findById(customerId, cleanOrgId, overrideClient);
  }

  public static async findById(
    customerId: string,
    organizationId: string,
    overrideClient?: unknown
  ): Promise<CustomerProfile | null> {
    const cleanOrgId = this.validateOrganizationId(organizationId);
    const res = await this.executeSql(
      `SELECT c.id, c.organization_id, c.primary_center_id, c.farmer_code, c.full_name,
              c.normalized_mobile_number, c.status, c.registration_status, c.bank_name,
              c.bank_account_number, c.bank_ifsc_code, c.bank_account_holder_name,
              c.is_deleted, c.deleted_at, c.deletion_reason, c.created_at, c.updated_at
       FROM customers c
       WHERE c.id = $1 AND c.organization_id = $2;`,
      [customerId, cleanOrgId],
      cleanOrgId,
      overrideClient
    );

    if (res.rows.length === 0) return null;
    const row = res.rows[0] as RawCustomerRow;

    const [addrRes, catRes] = await Promise.all([
      this.executeSql<CustomerAddress>(
        `SELECT village,
                hamlet_area AS "hamletArea",
                taluka_subdistrict AS "talukaSubdistrict",
                district,
                state,
                postal_code AS "postalCode"
         FROM customer_addresses
         WHERE customer_id = $1;`,
        [customerId],
        cleanOrgId,
        overrideClient
      ),
      this.executeSql<{ milk_category: string; is_authorized: boolean }>(
        `SELECT milk_category, is_authorized
         FROM customer_milk_categories
         WHERE customer_id = $1;`,
        [customerId],
        cleanOrgId,
        overrideClient
      ),
    ]);

    row.customer_addresses = addrRes.rows;
    row.customer_milk_categories = catRes.rows;
    return mapRowToProfile(row);
  }

  public static async findAll(
    filter: CustomerQueryFilter,
    overrideClient?: unknown
  ): Promise<PaginatedCustomersResult> {
    return this.listPaginated(filter, overrideClient);
  }

  public static async listPaginated(
    filter: CustomerQueryFilter,
    overrideClient?: unknown
  ): Promise<PaginatedCustomersResult> {
    const cleanOrgId = this.validateOrganizationId(filter.organizationId);
    const params: unknown[] = [cleanOrgId];
    let where = 'WHERE c.organization_id = $1';

    if (filter.status === CustomerStatus.SOFT_DELETED || (filter.status as string) === 'SOFT_DELETED') {
      where += ' AND c.is_deleted = TRUE';
    } else {
      where += ' AND c.is_deleted = FALSE';
      if (filter.status) {
        params.push(filter.status);
        where += ` AND c.status = $${params.length}`;
      }
    }

    if (filter.centerId) {
      params.push(filter.centerId);
      where += ` AND c.primary_center_id = $${params.length}`;
    }

    if (filter.search) {
      params.push(`%${filter.search}%`);
      where += ` AND (c.full_name ILIKE $${params.length} OR c.normalized_mobile_number ILIKE $${params.length} OR c.farmer_code ILIKE $${params.length})`;
    }

    const countRes = await this.executeSql(
      `SELECT COUNT(*) as total FROM customers c ${where};`,
      params,
      cleanOrgId,
      overrideClient
    );
    const total = parseInt(countRes.rows[0].total, 10);

    const page = Math.max(1, Number(filter.page) || 1);
    const limit = Math.max(1, Number(filter.limit) || 20);
    const offset = (page - 1) * limit;
    params.push(limit, offset);

    const sortCol =
      filter.sortBy === 'farmer_code'
        ? 'c.farmer_code'
        : filter.sortBy === 'full_name'
        ? 'c.full_name'
        : 'c.created_at';
    const sortDir = (filter.sortOrder || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const listRes = await this.executeSql(
      `SELECT c.id, c.organization_id, c.primary_center_id, c.farmer_code, c.full_name,
              c.normalized_mobile_number, c.status, c.registration_status, c.bank_name,
              c.bank_account_number, c.bank_ifsc_code, c.bank_account_holder_name,
              c.is_deleted, c.deleted_at, c.deletion_reason, c.created_at, c.updated_at,
              COALESCE(
                (SELECT json_agg(json_build_object(
                  'village', ca.village,
                  'hamletArea', ca.hamlet_area,
                  'talukaSubdistrict', ca.taluka_subdistrict,
                  'district', ca.district,
                  'state', ca.state,
                  'postalCode', ca.postal_code
                )) FROM customer_addresses ca WHERE ca.customer_id = c.id),
                '[]'::json
              ) as customer_addresses,
              COALESCE(
                (SELECT json_agg(json_build_object(
                  'milk_category', cmc.milk_category,
                  'is_authorized', cmc.is_authorized
                )) FROM customer_milk_categories cmc WHERE cmc.customer_id = c.id),
                '[]'::json
              ) as customer_milk_categories
       FROM customers c
       ${where}
       ORDER BY ${sortCol} ${sortDir}
       LIMIT $${params.length - 1} OFFSET $${params.length};`,
      params,
      cleanOrgId,
      overrideClient
    );

    const items = listRes.rows.map(r => mapRowToProfile(r as RawCustomerRow));
    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  public static async update(
    customerId: string,
    organizationId: string,
    params: UpdateCustomerParams,
    updatedBy: string,
    overrideClient?: unknown
  ): Promise<CustomerProfile> {
    const cleanOrgId = this.validateOrganizationId(organizationId);
    if (params.fullName) {
      await this.executeSql(
        `UPDATE customers SET full_name = $1, updated_at = NOW(), version = version + 1 WHERE id = $2 AND organization_id = $3;`,
        [params.fullName.trim(), customerId, cleanOrgId],
        cleanOrgId,
        overrideClient
      );
    }

    if (params.address) {
      const a = params.address;
      await this.executeSql(
        `INSERT INTO customer_addresses (customer_id, village, hamlet_area, taluka_subdistrict, district, state, postal_code)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (customer_id)
         DO UPDATE SET village = EXCLUDED.village, hamlet_area = EXCLUDED.hamlet_area,
                       taluka_subdistrict = EXCLUDED.taluka_subdistrict, district = EXCLUDED.district,
                       state = EXCLUDED.state, postal_code = EXCLUDED.postal_code, updated_at = NOW();`,
        [
          customerId,
          a.village || 'Village',
          a.hamletArea || null,
          a.talukaSubdistrict || 'Taluka',
          a.district || 'District',
          a.state || 'Maharashtra',
          a.postalCode || '416001',
        ],
        cleanOrgId,
        overrideClient
      );
    }

    if (params.permittedCategories && params.permittedCategories.length > 0) {
      await this.executeSql(
        `UPDATE customer_milk_categories SET is_authorized = FALSE WHERE customer_id = $1;`,
        [customerId],
        cleanOrgId,
        overrideClient
      );
      for (const cat of params.permittedCategories) {
        await this.executeSql(
          `INSERT INTO customer_milk_categories (customer_id, milk_category, is_authorized, authorized_at, authorized_by)
           VALUES ($1, $2, TRUE, NOW(), $3)
           ON CONFLICT (customer_id, milk_category)
           DO UPDATE SET is_authorized = TRUE, authorized_at = NOW(), authorized_by = $3;`,
          [customerId, cat, updatedBy],
          cleanOrgId,
          overrideClient
        );
      }
    }

    const updated = await this.findById(customerId, cleanOrgId, overrideClient);
    return updated!;
  }

  public static async softDeleteAtomic(
    customerId: string,
    organizationId: string,
    deletedBy: string,
    reason: string,
    overrideClient?: unknown
  ): Promise<CustomerProfile> {
    const cleanOrgId = this.validateOrganizationId(organizationId);
    await this.executeSql(
      `SELECT public.soft_delete_customer($1, $2, $3, $4);`,
      [customerId, cleanOrgId, deletedBy, reason],
      cleanOrgId,
      overrideClient
    );
    const updated = await this.findById(customerId, cleanOrgId, overrideClient);
    return updated!;
  }

  public static async restoreAtomic(
    customerId: string,
    organizationId: string,
    restoredBy: string,
    reason: string,
    overrideClient?: unknown
  ): Promise<CustomerProfile> {
    const cleanOrgId = this.validateOrganizationId(organizationId);
    await this.executeSql(
      `SELECT public.restore_customer($1, $2, $3, $4);`,
      [customerId, cleanOrgId, restoredBy, reason],
      cleanOrgId,
      overrideClient
    );
    const updated = await this.findById(customerId, cleanOrgId, overrideClient);
    return updated!;
  }
}
