import type pg from 'pg';
import { DomainError, NotFoundError } from '../../domain/errors/index.js';
import {
  IDatabaseClient,
  TenantDatabaseUnavailableError,
  tenantDbManager,
} from '../../infrastructure/database/TenantDatabaseManager.js';
import { logger } from '../../shared/logger/index.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLATFORM_FEDERATION_ORG_ID = '00000000-0000-0000-0000-000000000001';
const VALID_CENTER_STATUSES = new Set(['ACTIVE', 'INACTIVE', 'SUSPENDED']);
const VALID_ORG_STATUSES = new Set(['ACTIVE', 'INACTIVE', 'SUSPENDED']);

const DEFAULT_COLLECTION_SHIFTS = [
  {
    shiftType: 'MORNING',
    startTime: '05:00:00',
    endTime: '11:00:00',
    gracePeriodMinutes: 30,
  },
  {
    shiftType: 'EVENING',
    startTime: '16:00:00',
    endTime: '21:00:00',
    gracePeriodMinutes: 30,
  },
] as const;

const ORG_FOUNDATION_COLUMNS = [
  'id',
  'name',
  'code',
  'status',
  'address_line1',
  'village_locality',
  'city',
  'district',
  'state',
  'postal_code',
  'country',
  'business_phone',
  'business_email',
  'latitude',
  'longitude',
  'formatted_address',
  'place_id',
  'location_updated_at',
  'timezone',
  'primary_admin_activated',
  'activated_at',
  'created_at',
  'updated_at',
] as const;

const ORG_CORE_COLUMNS = ['id', 'name', 'code', 'status'] as const;

const CENTER_FOUNDATION_COLUMNS = [
  'id',
  'organization_id',
  'code',
  'name',
  'address_line1',
  'address_line2',
  'village_town',
  'district',
  'state',
  'postal_code',
  'country',
  'contact_phone',
  'contact_email',
  'timezone',
  'status',
  'latitude',
  'longitude',
  'formatted_address',
  'place_id',
  'location_updated_at',
  'created_at',
  'updated_at',
] as const;

const CENTER_CORE_COLUMNS = [
  'id',
  'organization_id',
  'code',
  'name',
  'address_line1',
  'village_town',
  'district',
  'state',
  'postal_code',
  'contact_phone',
  'timezone',
  'status',
] as const;

const USER_FOUNDATION_COLUMNS = [
  'id',
  'organization_id',
  'username',
  'full_name',
  'email',
  'phone_number',
  'mobile_number',
  'normalized_mobile_number',
  'role',
  'user_role',
  'status',
  'auth_user_id',
  'activated_at',
  'counter_name',
  'created_at',
  'updated_at',
] as const;

const USER_CORE_COLUMNS = [
  'id',
  'organization_id',
  'username',
  'full_name',
  'email',
  'phone_number',
  'role',
  'status',
] as const;

export class TenantFoundationSyncError extends DomainError {
  constructor(
    message: string,
    code = 'TENANT_FOUNDATION_SYNC_FAILED',
    statusCode = 500,
    details?: unknown
  ) {
    super(message, code, statusCode, details);
  }
}

export interface SyncTenantFoundationOptions {
  /**
   * Optional pre-opened tenant DB client (used during provisioning verification before mapping is ACTIVE).
   */
  tenantDb?: IDatabaseClient;
  /**
   * Sync organization-scoped staff/admin users & center assignments (default: true).
   */
  syncUsers?: boolean;
  /**
   * Ensure idempotent operational defaults in center_settings & collection_shifts without overwriting custom config (default: true).
   */
  ensureOperationalDefaults?: boolean;
  /**
   * Require at least one ACTIVE center in both central DB and verified tenant DB (default: true).
   */
  requireActiveCenter?: boolean;
  /**
   * Audit context explaining what triggered synchronization.
   */
  trigger?:
    | 'PROVISIONING'
    | 'RETRY_PROVISIONING'
    | 'SUPER_ADMIN_REINIT'
    | 'REGISTRATION_REPAIR'
    | 'LOCATION_SYNC'
    | 'MANUAL_SYNC';
}

export interface SyncTenantFoundationResult {
  organizationId: string;
  organizationCode: string;
  organizationName: string;
  syncedCenterIds: string[];
  activeCenterIds: string[];
  defaultActiveCenterId: string | null;
  syncedCenterCount: number;
  activeCenterCount: number;
  syncedUserCount: number;
  syncedUserCenterAssignmentCount: number;
  initializedSettingsCount: number;
  initializedShiftsCount: number;
  verifiedAt: string;
}

export interface TenantCenterRepairResult {
  organizationId: string;
  centerId: string;
  centerCode: string;
  centerName: string;
  repaired: boolean;
  syncResult: SyncTenantFoundationResult | null;
}

type QueryExecutor = {
  query<T extends pg.QueryResultRow = any>(text: string, params?: any[]): Promise<pg.QueryResult<T>>;
};

async function getTableColumns(executor: QueryExecutor, tableName: string): Promise<Set<string>> {
  try {
    const res = await executor.query<{ column_name: string }>(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1;`,
      [tableName]
    );
    return new Set(res.rows.map((r) => String(r.column_name).toLowerCase()));
  } catch {
    return new Set<string>();
  }
}

function intersectColumns(
  preferred: readonly string[],
  availableA: Set<string>,
  availableB: Set<string>,
  fallback: readonly string[]
): string[] {
  if (availableA.size === 0 || availableB.size === 0) {
    return [...fallback];
  }
  const matched = preferred.filter((col) => availableA.has(col) && availableB.has(col));
  return matched.length > 0 ? matched : [...fallback];
}

function buildUpsertSql(
  tableName: string,
  columns: string[],
  conflictColumn = 'id',
  immutableColumns: Set<string> = new Set(['id', 'created_at'])
): string {
  const colList = columns.join(', ');
  const placeholders = columns.map((_, idx) => `$${idx + 1}`).join(', ');
  const updateAssignments = columns
    .filter((col) => col !== conflictColumn && !immutableColumns.has(col))
    .map((col) => `${col} = EXCLUDED.${col}`);

  if (updateAssignments.length === 0) {
    return `INSERT INTO ${tableName} (${colList}) VALUES (${placeholders}) ON CONFLICT (${conflictColumn}) DO NOTHING;`;
  }

  return `INSERT INTO ${tableName} (${colList}) VALUES (${placeholders}) ON CONFLICT (${conflictColumn}) DO UPDATE SET ${updateAssignments.join(', ')};`;
}

/**
 * Reusable, idempotent tenant foundation synchronization service.
 * Synchronizes authoritative organization, center, operational default configuration,
 * and organization-scoped user assignment data from central control-plane PostgreSQL
 * into the dairy's isolated tenant PostgreSQL database.
 */
export async function syncTenantFoundationData(
  organizationId: string,
  options: SyncTenantFoundationOptions = {}
): Promise<SyncTenantFoundationResult> {
  const cleanOrgId = typeof organizationId === 'string' ? organizationId.trim() : '';
  if (!UUID_REGEX.test(cleanOrgId)) {
    throw new TenantFoundationSyncError(
      'Valid organization UUID is strictly required for tenant foundation synchronization.',
      'INVALID_ORGANIZATION_ID',
      400
    );
  }
  if (cleanOrgId.toLowerCase() === PLATFORM_FEDERATION_ORG_ID) {
    throw new TenantFoundationSyncError(
      'Platform federation organization cannot be synchronized as a dairy tenant.',
      'PLATFORM_ORG_FORBIDDEN',
      403
    );
  }

  const syncUsers = options.syncUsers !== false;
  const ensureOperationalDefaults = options.ensureOperationalDefaults !== false;
  const requireActiveCenter = options.requireActiveCenter !== false;
  const trigger = options.trigger || 'MANUAL_SYNC';

  const controlDb = tenantDbManager.getControlPlaneDb();

  // 1. Read authoritative organization record from central control-plane
  const cpOrgCols = await getTableColumns(controlDb, 'organizations');
  const cpOrgSelectCols =
    cpOrgCols.size > 0
      ? ORG_FOUNDATION_COLUMNS.filter((col) => cpOrgCols.has(col))
      : [...ORG_CORE_COLUMNS];

  const cpOrgRes = await controlDb.query<Record<string, any>>(
    `SELECT ${cpOrgSelectCols.join(', ')}
     FROM organizations
     WHERE id = $1
     LIMIT 1;`,
    [cleanOrgId]
  );

  const cpOrg = cpOrgRes.rows[0];
  if (!cpOrg) {
    throw new NotFoundError(
      `Organization '${cleanOrgId}' was not found in central control-plane database.`,
      'DAIRY_NOT_FOUND'
    );
  }

  const normalizedOrgStatus = String(cpOrg.status || 'ACTIVE').trim().toUpperCase();
  if (!VALID_ORG_STATUSES.has(normalizedOrgStatus)) {
    throw new TenantFoundationSyncError(
      `Central organization '${cleanOrgId}' has invalid status '${cpOrg.status}'.`,
      'INVALID_CENTRAL_ORG_STATUS',
      422
    );
  }
  cpOrg.status = normalizedOrgStatus;

  // 2. Fetch all collection center records belonging strictly to this exact organization
  const cpCenterCols = await getTableColumns(controlDb, 'dairy_centers');
  const cpCenterSelectCols =
    cpCenterCols.size > 0
      ? CENTER_FOUNDATION_COLUMNS.filter((col) => cpCenterCols.has(col))
      : [...CENTER_CORE_COLUMNS];

  const cpCentersRes = await controlDb.query<Record<string, any>>(
    `SELECT ${cpCenterSelectCols.join(', ')}
     FROM dairy_centers
     WHERE organization_id = $1
     ORDER BY CASE WHEN UPPER(code) = 'C-01' THEN 0 ELSE 1 END, created_at ASC, id ASC;`,
    [cleanOrgId]
  );

  const cpCenters = cpCentersRes.rows;
  for (const center of cpCenters) {
    if (String(center.organization_id || '').toLowerCase() !== cleanOrgId.toLowerCase()) {
      throw new TenantFoundationSyncError(
        `Cross-organization center contamination detected while reading control-plane centers for '${cleanOrgId}'.`,
        'CROSS_TENANT_CENTER_CONTAMINATION',
        500
      );
    }
    const centerStatus = String(center.status || '').trim().toUpperCase();
    if (!VALID_CENTER_STATUSES.has(centerStatus)) {
      throw new TenantFoundationSyncError(
        `Center '${center.code || center.id}' has unsupported status '${center.status}'.`,
        'INVALID_CENTRAL_CENTER_STATUS',
        422
      );
    }
    center.status = centerStatus;
  }

  const activeCentralCenters = cpCenters.filter((c) => c.status === 'ACTIVE');
  if (requireActiveCenter && activeCentralCenters.length === 0) {
    throw new TenantFoundationSyncError(
      'Central database has no ACTIVE collection center configured for this dairy. Configure or activate a collection center before marking tenant operational.',
      'CENTRAL_NO_ACTIVE_CENTER',
      422,
      {
        organizationId: cleanOrgId,
        totalCentralCenters: cpCenters.length,
        activeCentralCenters: 0,
      }
    );
  }

  // 3. Fetch organization-scoped users & user_center_assignments if enabled
  let cpUsers: Record<string, any>[] = [];
  let cpUserCols = new Set<string>();
  let cpAssignments: Array<{
    id: string;
    user_id: string;
    center_id: string;
    is_primary: boolean;
    assigned_at?: string | Date | null;
  }> = [];

  if (syncUsers) {
    cpUserCols = await getTableColumns(controlDb, 'users');
    const cpUserSelectCols =
      cpUserCols.size > 0
        ? USER_FOUNDATION_COLUMNS.filter((col) => cpUserCols.has(col))
        : [...USER_CORE_COLUMNS];

    const cpUsersRes = await controlDb.query<Record<string, any>>(
      `SELECT ${cpUserSelectCols.join(', ')}
       FROM users
       WHERE organization_id = $1
       ORDER BY created_at ASC, id ASC;`,
      [cleanOrgId]
    );
    cpUsers = cpUsersRes.rows.filter(
      (u) => String(u.organization_id || '').toLowerCase() === cleanOrgId.toLowerCase()
    );

    const cpUserIds = new Set(cpUsers.map((u) => String(u.id).toLowerCase()));
    const cpCenterIds = new Set(cpCenters.map((c) => String(c.id).toLowerCase()));

    const cpAssignRes = await controlDb.query<{
      id: string;
      user_id: string;
      center_id: string;
      is_primary: boolean;
      assigned_at?: string | Date | null;
    }>(
      `SELECT uca.id, uca.user_id, uca.center_id, uca.is_primary, uca.assigned_at
       FROM user_center_assignments uca
       INNER JOIN users u ON u.id = uca.user_id
       INNER JOIN dairy_centers dc ON dc.id = uca.center_id
       WHERE u.organization_id = $1
         AND dc.organization_id = $1;`,
      [cleanOrgId]
    );

    cpAssignments = cpAssignRes.rows.filter(
      (row) =>
        cpUserIds.has(String(row.user_id).toLowerCase()) &&
        cpCenterIds.has(String(row.center_id).toLowerCase())
    );
  }

  // 4. Resolve strict tenant DB (or verified provisioning DB client)
  const tenantDb =
    options.tenantDb ??
    (await tenantDbManager.getStrictTenantDb(cleanOrgId, {
      strictOperational: true,
    }));

  // 5. Execute idempotent upsert + verification inside a single tenant transaction
  const syncResult = await tenantDb.withTransaction(async (client) => {
    const [
      tenantOrgCols,
      tenantCenterCols,
      tenantUserCols,
      tenantSettingsCols,
      tenantShiftsCols,
    ] = await Promise.all([
      getTableColumns(client, 'organizations'),
      getTableColumns(client, 'dairy_centers'),
      syncUsers ? getTableColumns(client, 'users') : Promise.resolve(new Set<string>()),
      ensureOperationalDefaults
        ? getTableColumns(client, 'center_settings')
        : Promise.resolve(new Set<string>()),
      ensureOperationalDefaults
        ? getTableColumns(client, 'collection_shifts')
        : Promise.resolve(new Set<string>()),
    ]);

    // 5a. Guard against cross-organization records already polluting this tenant database
    const foreignOrgCheck = await client.query<{ id: string }>(
      `SELECT id FROM dairy_centers WHERE organization_id <> $1 LIMIT 1;`,
      [cleanOrgId]
    );
    if (foreignOrgCheck.rows.length > 0) {
      throw new TenantFoundationSyncError(
        `Tenant database contains collection centers belonging to another organization. Aborting synchronization for '${cleanOrgId}'.`,
        'CROSS_TENANT_CENTER_CONTAMINATION',
        409
      );
    }

    // 5b. Upsert authoritative organization row
    const orgInsertCols = intersectColumns(
      ORG_FOUNDATION_COLUMNS,
      cpOrgCols,
      tenantOrgCols,
      ORG_CORE_COLUMNS
    );
    const orgUpsertSql = buildUpsertSql('organizations', orgInsertCols, 'id');
    await client.query(
      orgUpsertSql,
      orgInsertCols.map((col) => cpOrg[col] ?? null)
    );

    // 5c. Upsert every central collection center belonging to this organization
    const centerInsertCols = intersectColumns(
      CENTER_FOUNDATION_COLUMNS,
      cpCenterCols,
      tenantCenterCols,
      CENTER_CORE_COLUMNS
    );
    const centerUpsertSql = buildUpsertSql('dairy_centers', centerInsertCols, 'id');

    let initializedSettingsCount = 0;
    let initializedShiftsCount = 0;

    for (const center of cpCenters) {
      // Protect (organization_id, code) uniqueness against mismatched UUID collision
      const codeConflict = await client.query<{ id: string }>(
        `SELECT id
         FROM dairy_centers
         WHERE organization_id = $1
           AND LOWER(code) = LOWER($2)
           AND id <> $3
         LIMIT 1;`,
        [cleanOrgId, center.code, center.id]
      );
      if (codeConflict.rows.length > 0) {
        throw new TenantFoundationSyncError(
          `Tenant database has a conflicting center UUID for code '${center.code}' under organization '${cleanOrgId}'.`,
          'CENTER_CODE_UUID_CONFLICT',
          409,
          {
            organizationId: cleanOrgId,
            centerCode: center.code,
            centralCenterId: center.id,
            conflictingTenantCenterId: codeConflict.rows[0]?.id,
          }
        );
      }

      const normalizedCenter: Record<string, any> = {
        ...center,
        timezone: center.timezone || cpOrg.timezone || 'Asia/Kolkata',
      };

      await client.query(
        centerUpsertSql,
        centerInsertCols.map((col) => normalizedCenter[col] ?? null)
      );

      // 5d. Ensure baseline operational rows in center_settings and collection_shifts without overwriting dairy settings
      if (ensureOperationalDefaults) {
        if (tenantSettingsCols.size === 0 || tenantSettingsCols.has('center_id')) {
          const settingsTimezone = center.timezone || cpOrg.timezone || 'Asia/Kolkata';
          if (tenantSettingsCols.size === 0 || tenantSettingsCols.has('business_timezone')) {
            const settingsRes = await client.query<{ id: string }>(
              `INSERT INTO center_settings (center_id, business_timezone)
               VALUES ($1, $2)
               ON CONFLICT (center_id) DO NOTHING
               RETURNING id;`,
              [center.id, settingsTimezone]
            );
            initializedSettingsCount += settingsRes.rows.length;
          } else {
            const settingsRes = await client.query<{ id: string }>(
              `INSERT INTO center_settings (center_id)
               VALUES ($1)
               ON CONFLICT (center_id) DO NOTHING
               RETURNING id;`,
              [center.id]
            );
            initializedSettingsCount += settingsRes.rows.length;
          }
        }

        if (tenantShiftsCols.size === 0 || tenantShiftsCols.has('center_id')) {
          for (const shift of DEFAULT_COLLECTION_SHIFTS) {
            const shiftRes = await client.query<{ id: string }>(
              `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
               VALUES ($1, $2, $3, $4, $5, TRUE)
               ON CONFLICT (center_id, shift_type) DO NOTHING
               RETURNING id;`,
              [
                center.id,
                shift.shiftType,
                shift.startTime,
                shift.endTime,
                shift.gracePeriodMinutes,
              ]
            );
            initializedShiftsCount += shiftRes.rows.length;
          }
        }
      }
    }

    // 5e. Synchronize organization-scoped users & user_center_assignments
    let syncedUserCount = 0;
    let syncedUserCenterAssignmentCount = 0;

    if (syncUsers && cpUsers.length > 0) {
      const userInsertCols = intersectColumns(
        USER_FOUNDATION_COLUMNS,
        cpUserCols,
        tenantUserCols,
        USER_CORE_COLUMNS
      );
      const userUpsertSql = buildUpsertSql('users', userInsertCols, 'id');

      for (const user of cpUsers) {
        const sanitizedUser: Record<string, any> = {
          ...user,
          phone_number:
            (user.phone_number && String(user.phone_number).trim()) ||
            (user.mobile_number && String(user.mobile_number).trim()) ||
            null,
          role: String(user.role || user.user_role || 'COLLECTION_OPERATOR').trim().toUpperCase(),
          status: String(user.status || 'INACTIVE').trim().toUpperCase(),
        };

        if (!sanitizedUser.phone_number) {
          throw new TenantFoundationSyncError(
            `Control-plane user '${user.id}' lacks a phone_number required for tenant user synchronization.`,
            'INVALID_CENTRAL_USER_DATA',
            422
          );
        }

        await client.query(
          userUpsertSql,
          userInsertCols.map((col) => sanitizedUser[col] ?? null)
        );
        syncedUserCount++;
      }

      for (const assignment of cpAssignments) {
        await client.query(
          `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
           VALUES ($1, $2, $3, $4, COALESCE($5, NOW()))
           ON CONFLICT (user_id, center_id) DO UPDATE SET is_primary = EXCLUDED.is_primary;`,
          [
            assignment.id,
            assignment.user_id,
            assignment.center_id,
            Boolean(assignment.is_primary),
            assignment.assigned_at ?? null,
          ]
        );
        syncedUserCenterAssignmentCount++;
      }
    }

    // 5f. Strict verification in tenant DB before committing
    const verifiedCentersRes = await client.query<{
      id: string;
      organization_id: string;
      code: string;
      name: string;
      status: string;
    }>(
      `SELECT id, organization_id, code, name, status
       FROM dairy_centers
       ORDER BY CASE WHEN UPPER(code) = 'C-01' THEN 0 ELSE 1 END, created_at ASC, id ASC;`
    );

    const tenantCenters = verifiedCentersRes.rows;
    const tenantCenterById = new Map(tenantCenters.map((row) => [row.id.toLowerCase(), row]));

    for (const row of tenantCenters) {
      if (String(row.organization_id).toLowerCase() !== cleanOrgId.toLowerCase()) {
        throw new TenantFoundationSyncError(
          `Verification failed: tenant database contains center '${row.id}' belonging to organization '${row.organization_id}' instead of '${cleanOrgId}'.`,
          'CROSS_TENANT_CENTER_CONTAMINATION',
          409
        );
      }
    }

    for (const cpCenter of cpCenters) {
      const mirrored = tenantCenterById.get(String(cpCenter.id).toLowerCase());
      if (!mirrored) {
        throw new TenantFoundationSyncError(
          `Verification failed: center '${cpCenter.code}' (${cpCenter.id}) missing from tenant database after sync.`,
          'TENANT_CENTER_SYNC_INCOMPLETE',
          500
        );
      }
      if (String(mirrored.status).toUpperCase() !== String(cpCenter.status).toUpperCase()) {
        throw new TenantFoundationSyncError(
          `Verification failed: center '${cpCenter.code}' status mismatch (expected ${cpCenter.status}, got ${mirrored.status}).`,
          'TENANT_CENTER_STATUS_MISMATCH',
          500
        );
      }
    }

    const activeTenantCenters = tenantCenters.filter(
      (c) => String(c.status).toUpperCase() === 'ACTIVE'
    );
    if (requireActiveCenter && activeTenantCenters.length === 0) {
      throw new TenantFoundationSyncError(
        `Verification failed: tenant database for dairy '${cpOrg.code}' contains zero ACTIVE collection centers.`,
        'TENANT_NO_ACTIVE_CENTER',
        422
      );
    }

    return {
      organizationId: cleanOrgId,
      organizationCode: String(cpOrg.code),
      organizationName: String(cpOrg.name),
      syncedCenterIds: cpCenters.map((c) => String(c.id)),
      activeCenterIds: activeTenantCenters.map((c) => String(c.id)),
      defaultActiveCenterId: activeTenantCenters[0]?.id ?? null,
      syncedCenterCount: cpCenters.length,
      activeCenterCount: activeTenantCenters.length,
      syncedUserCount,
      syncedUserCenterAssignmentCount,
      initializedSettingsCount,
      initializedShiftsCount,
      verifiedAt: new Date().toISOString(),
    };
  });

  logger.info(
    {
      organizationId: syncResult.organizationId,
      organizationCode: syncResult.organizationCode,
      trigger,
      syncedCenterCount: syncResult.syncedCenterCount,
      activeCenterCount: syncResult.activeCenterCount,
      syncedUserCount: syncResult.syncedUserCount,
      syncedUserCenterAssignmentCount: syncResult.syncedUserCenterAssignmentCount,
      initializedSettingsCount: syncResult.initializedSettingsCount,
      initializedShiftsCount: syncResult.initializedShiftsCount,
      defaultActiveCenterId: syncResult.defaultActiveCenterId,
    },
    'Synchronized authoritative tenant foundation data'
  );

  return syncResult;
}

/**
 * Phase 3: Controlled, idempotent repair/reconciliation mechanism for an already-ACTIVE
 * tenant whose tenant-side default collection center row is missing during customer registration.
 * Never deletes/recreates databases and never fabricates fake centers if central DB has none.
 */
export async function repairTenantCentersForRegistration(
  organizationId: string
): Promise<TenantCenterRepairResult> {
  const cleanOrgId = typeof organizationId === 'string' ? organizationId.trim() : '';
  if (!UUID_REGEX.test(cleanOrgId)) {
    throw new TenantFoundationSyncError(
      'Valid organization UUID is required for collection center repair.',
      'INVALID_ORGANIZATION_ID',
      400
    );
  }

  // Step 1-2: Confirm authoritative ACTIVE tenant database mapping & get strict tenant DB handle
  const controlDb = tenantDbManager.getControlPlaneDb();
  const mappingRes = await controlDb.query<{ provisioning_status: string }>(
    `SELECT provisioning_status FROM dairy_database_mappings WHERE dairy_id = $1 LIMIT 1;`,
    [cleanOrgId]
  );
  const provisioningStatus = String(
    mappingRes.rows[0]?.provisioning_status ||
      tenantDbManager.getTenantMapping(cleanOrgId)?.provisioningStatus ||
      'UNMAPPED'
  ).toUpperCase();

  if (provisioningStatus !== 'ACTIVE') {
    throw new TenantDatabaseUnavailableError(
      cleanOrgId,
      provisioningStatus,
      `Tenant database for dairy '${cleanOrgId}' is in status '${provisioningStatus}' and cannot undergo active-tenant center repair.`
    );
  }

  const tenantDb = await tenantDbManager.getStrictTenantDb(cleanOrgId, {
    strictOperational: true,
  });

  // Check if an ACTIVE center already exists before syncing
  const existingActiveRes = await tenantDb.query<{
    id: string;
    organization_id: string;
    code: string;
    name: string;
    status: string;
  }>(
    `SELECT id, organization_id, code, name, status
     FROM dairy_centers
     WHERE organization_id = $1 AND status = 'ACTIVE'
     ORDER BY CASE WHEN UPPER(code) = 'C-01' THEN 0 ELSE 1 END, created_at ASC, id ASC
     LIMIT 1;`,
    [cleanOrgId]
  );

  if (existingActiveRes.rows[0]) {
    const existing = existingActiveRes.rows[0];
    return {
      organizationId: cleanOrgId,
      centerId: existing.id,
      centerCode: existing.code,
      centerName: existing.name,
      repaired: false,
      syncResult: null,
    };
  }

  // Step 3-7: Synchronize central centers & verify tenant center row + ACTIVE status + org ownership
  const syncResult = await syncTenantFoundationData(cleanOrgId, {
    tenantDb,
    syncUsers: true,
    ensureOperationalDefaults: true,
    requireActiveCenter: true,
    trigger: 'REGISTRATION_REPAIR',
  });

  const verifiedRes = await tenantDb.query<{
    id: string;
    organization_id: string;
    code: string;
    name: string;
    status: string;
  }>(
    `SELECT id, organization_id, code, name, status
     FROM dairy_centers
     WHERE organization_id = $1 AND status = 'ACTIVE'
     ORDER BY CASE WHEN UPPER(code) = 'C-01' THEN 0 ELSE 1 END, created_at ASC, id ASC
     LIMIT 1;`,
    [cleanOrgId]
  );

  const repairedCenter = verifiedRes.rows[0];
  if (
    !repairedCenter ||
    String(repairedCenter.organization_id).toLowerCase() !== cleanOrgId.toLowerCase() ||
    String(repairedCenter.status).toUpperCase() !== 'ACTIVE'
  ) {
    throw new TenantFoundationSyncError(
      'Collection center reconciliation completed without an ACTIVE center belonging to the requested dairy.',
      'TENANT_NO_ACTIVE_CENTER',
      422
    );
  }

  return {
    organizationId: cleanOrgId,
    centerId: repairedCenter.id,
    centerCode: repairedCenter.code,
    centerName: repairedCenter.name,
    repaired: true,
    syncResult,
  };
}
