import { db } from '../../../infrastructure/database/PostgresPool.js';
import { logger } from '../../../shared/logger/index.js';
import { tenantDbManager } from '../../../infrastructure/database/TenantDatabaseManager.js';
import { DomainError } from '../../../domain/errors/index.js';

export interface NearbyDairyResult {
  id: string;
  dairyId: string;
  name: string;
  dairyName: string;
  code: string;
  registrationNumber: string;
  village: string | null;
  district: string;
  state: string | null;
  contactPhone: string | null;
  associatedPerson: string | null;
  adminName: string | null;
  associatedPersonPhone: string | null;
  centerId: string | null;
  centerCode: string | null;
  centerName: string | null;
  latitude: number | null;
  longitude: number | null;
  formattedAddress: string | null;
  distanceKm: number | null;
  distanceMeters: number | null;
  distanceLabel: string | null;
  isActive: boolean;
  discoveryStatus: string;
  provisioningStatus?: string;
  isRegistrationEligible?: boolean;
  registrationBlockReason?: string;
  isOperational?: boolean;
}

export interface NearbyDairiesOutput {
  items: NearbyDairyResult[];
  searchRadiusMeters: number;
  totalFound: number;
}

// Default search radius: 50 km (covers typical district & neighboring talukas)
// Extended to 150 km when no GPS coordinates supplied (regional directory mode)
const DEFAULT_RADIUS_KM = 50;
const EXTENDED_RADIUS_KM = 150;

export class GetNearbyDairiesUseCase {
  public async execute(
    lat?: number,
    lng?: number,
    searchQuery?: string,
    radiusKm?: number
  ): Promise<NearbyDairyResult[]> {
    const hasCoords =
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      !isNaN(lat) &&
      !isNaN(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180;

    const effectiveRadiusKm = radiusKm ?? (hasCoords ? DEFAULT_RADIUS_KM : EXTENDED_RADIUS_KM);

    try {
      let sql: string;
      let params: any[];

      if (hasCoords) {
        // Haversine-based proximity search using PostgreSQL math
        // Returns dairies sorted nearest-first with accurate distance in km
        sql = `
          WITH haversine AS (
            SELECT
              o.id,
              o.code,
              o.name,
              o.status,
              o.latitude,
              o.longitude,
              o.formatted_address,
              o.village_locality,
              o.city,
              o.district,
              o.state,
              o.business_phone,
              -- Haversine great-circle distance in km
              (
                6371.0 * acos(
                  CASE 
                    WHEN (
                      cos(radians($1::double precision))
                      * cos(radians(o.latitude::double precision))
                      * cos(radians(o.longitude::double precision) - radians($2::double precision))
                      + sin(radians($1::double precision))
                      * sin(radians(o.latitude::double precision))
                    ) > 1.0 THEN 1.0
                    WHEN (
                      cos(radians($1::double precision))
                      * cos(radians(o.latitude::double precision))
                      * cos(radians(o.longitude::double precision) - radians($2::double precision))
                      + sin(radians($1::double precision))
                      * sin(radians(o.latitude::double precision))
                    ) < -1.0 THEN -1.0
                    ELSE (
                      cos(radians($1::double precision))
                      * cos(radians(o.latitude::double precision))
                      * cos(radians(o.longitude::double precision) - radians($2::double precision))
                      + sin(radians($1::double precision))
                      * sin(radians(o.latitude::double precision))
                    )
                  END
                )
              ) AS distance_km
            FROM organizations o
            WHERE
              o.id <> '00000000-0000-0000-0000-000000000001'
              AND UPPER(COALESCE(o.code, '')) <> 'DF-PLATFORM'
              AND o.latitude  IS NOT NULL
              AND o.longitude IS NOT NULL
              AND o.latitude  <> 0
              AND o.longitude <> 0
              AND o.latitude  BETWEEN -90  AND 90
              AND o.longitude BETWEEN -180 AND 180
              -- Bounding-box pre-filter to leverage the geo index
              AND o.latitude  BETWEEN ($1::double precision - ($4::double precision / 111.0))
                              AND     ($1::double precision + ($4::double precision / 111.0))
              AND o.longitude BETWEEN ($2::double precision - ($4::double precision / (111.0 * cos(radians($1::double precision)))))
                              AND     ($2::double precision + ($4::double precision / (111.0 * cos(radians($1::double precision)))))
              AND UPPER(o.status) NOT IN ('SUSPENDED', 'DELETED', 'DISABLED')
              AND (
                $3::text IS NULL OR $3 = ''
                OR LOWER(o.name)             LIKE LOWER('%' || $3 || '%')
                OR LOWER(COALESCE(o.village_locality, '')) LIKE LOWER('%' || $3 || '%')
                OR LOWER(COALESCE(o.district, ''))         LIKE LOWER('%' || $3 || '%')
                OR LOWER(COALESCE(o.code, ''))             LIKE LOWER('%' || $3 || '%')
              )
          )
          SELECT *
          FROM haversine
          WHERE distance_km <= $4::double precision
          ORDER BY distance_km ASC;
        `;
        params = [lat, lng, searchQuery || null, effectiveRadiusKm];
      } else {
        // No coordinates: return all eligible dairies, optionally filtered by search
        sql = `
          SELECT
            o.id,
            o.code,
            o.name,
            o.status,
            o.latitude,
            o.longitude,
            o.formatted_address,
            o.village_locality,
            o.city,
            o.district,
            o.state,
            o.business_phone,
            NULL::double precision AS distance_km
          FROM organizations o
          WHERE
            o.id <> '00000000-0000-0000-0000-000000000001'
            AND UPPER(COALESCE(o.code, '')) <> 'DF-PLATFORM'
            AND UPPER(o.status) NOT IN ('SUSPENDED', 'DELETED', 'DISABLED')
            AND (
              $1::text IS NULL OR $1 = ''
              OR LOWER(o.name)             LIKE LOWER('%' || $1 || '%')
              OR LOWER(COALESCE(o.village_locality, '')) LIKE LOWER('%' || $1 || '%')
              OR LOWER(COALESCE(o.district, ''))         LIKE LOWER('%' || $1 || '%')
              OR LOWER(COALESCE(o.code, ''))             LIKE LOWER('%' || $1 || '%')
            )
          ORDER BY o.name ASC;
        `;
        params = [searchQuery || null];
      }

      let result = await db.query(sql, params);

      // Progressive expansion: if zero dairies found within initial proximity radius,
      // fallback to returning nearest registered active dairies sorted nearest-first
      if (hasCoords && result.rows.length === 0) {
        const fallbackSql = `
          WITH haversine AS (
            SELECT
              o.id,
              o.code,
              o.name,
              o.status,
              o.latitude,
              o.longitude,
              o.formatted_address,
              o.village_locality,
              o.city,
              o.district,
              o.state,
              o.business_phone,
              (
                6371.0 * acos(
                  CASE 
                    WHEN (
                      cos(radians($1::double precision))
                      * cos(radians(o.latitude::double precision))
                      * cos(radians(o.longitude::double precision) - radians($2::double precision))
                      + sin(radians($1::double precision))
                      * sin(radians(o.latitude::double precision))
                    ) > 1.0 THEN 1.0
                    WHEN (
                      cos(radians($1::double precision))
                      * cos(radians(o.latitude::double precision))
                      * cos(radians(o.longitude::double precision) - radians($2::double precision))
                      + sin(radians($1::double precision))
                      * sin(radians(o.latitude::double precision))
                    ) < -1.0 THEN -1.0
                    ELSE (
                      cos(radians($1::double precision))
                      * cos(radians(o.latitude::double precision))
                      * cos(radians(o.longitude::double precision) - radians($2::double precision))
                      + sin(radians($1::double precision))
                      * sin(radians(o.latitude::double precision))
                    )
                  END
                )
              ) AS distance_km
            FROM organizations o
            WHERE
              o.id <> '00000000-0000-0000-0000-000000000001'
              AND UPPER(COALESCE(o.code, '')) <> 'DF-PLATFORM'
              AND o.latitude IS NOT NULL
              AND o.longitude IS NOT NULL
              AND o.latitude <> 0
              AND o.longitude <> 0
              AND o.latitude BETWEEN -90 AND 90
              AND o.longitude BETWEEN -180 AND 180
              AND UPPER(o.status) NOT IN ('SUSPENDED', 'DELETED', 'DISABLED')
              AND (
                $3::text IS NULL OR $3 = ''
                OR LOWER(o.name)             LIKE LOWER('%' || $3 || '%')
                OR LOWER(COALESCE(o.village_locality, '')) LIKE LOWER('%' || $3 || '%')
                OR LOWER(COALESCE(o.district, ''))         LIKE LOWER('%' || $3 || '%')
                OR LOWER(COALESCE(o.code, ''))             LIKE LOWER('%' || $3 || '%')
              )
          )
          SELECT *
          FROM haversine
          ORDER BY distance_km ASC
          LIMIT 20;
        `;
        result = await db.query(fallbackSql, [lat, lng, searchQuery || null]);
      }

      const dairyIds = result.rows.map((r: any) => String(r.id)).filter(Boolean);
      const mappingStatusByDairyId = new Map<string, string>();
      const adminByDairyId = new Map<string, { fullName: string | null; mobile: string | null }>();
      const centerByDairyId = new Map<string, { id: string; code: string; name: string }>();

      if (dairyIds.length > 0) {
        const placeholders = dairyIds.map((_, idx) => `$${idx + 1}`).join(', ');
        const [mapRes, adminRes, centerRes] = await Promise.all([
          db.query(
            `SELECT dairy_id, provisioning_status FROM dairy_database_mappings WHERE dairy_id::text IN (${placeholders});`,
            dairyIds
          ),
          db.query(
            `SELECT organization_id, full_name, COALESCE(mobile_number, phone_number) AS admin_mobile
             FROM users
             WHERE organization_id::text IN (${placeholders})
               AND (user_role IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_ADMIN') OR role IN ('DAIRY_ADMIN', 'SUPER_ADMIN'))
             ORDER BY created_at DESC;`,
            dairyIds
          ),
          db.query(
            `SELECT id, organization_id, code, name
             FROM dairy_centers
             WHERE organization_id::text IN (${placeholders}) AND status = 'ACTIVE'
             ORDER BY created_at ASC;`,
            dairyIds
          ),
        ]);

        for (const mRow of mapRes.rows) {
          if (mRow.dairy_id && mRow.provisioning_status) {
            mappingStatusByDairyId.set(String(mRow.dairy_id).toLowerCase(), String(mRow.provisioning_status).toUpperCase());
          }
        }
        for (const uRow of adminRes.rows) {
          const key = String(uRow.organization_id || '').toLowerCase();
          if (key && !adminByDairyId.has(key)) {
            adminByDairyId.set(key, {
              fullName: uRow.full_name || null,
              mobile: uRow.admin_mobile || null,
            });
          }
        }
        for (const cRow of centerRes.rows) {
          const key = String(cRow.organization_id || '').toLowerCase();
          if (key && !centerByDairyId.has(key)) {
            centerByDairyId.set(key, {
              id: cRow.id,
              code: cRow.code,
              name: cRow.name,
            });
          }
        }
      }

      return result.rows.map((row: any) => {
        const distKm = row.distance_km !== null && row.distance_km !== undefined
          ? parseFloat(Number(row.distance_km).toFixed(2))
          : null;
        const distMeters = distKm !== null ? Math.round(distKm * 1000) : null;

        let distanceLabel: string | null = null;
        if (distMeters !== null) {
          distanceLabel = distMeters < 1000
            ? `${distMeters} m`
            : `${(distMeters / 1000).toFixed(1)} km`;
        }

        const status = (row.status || '').toUpperCase();
        const isActive = !['SUSPENDED', 'DELETED', 'DISABLED', 'INACTIVE'].includes(status);
        const tenantMapping = tenantDbManager.getTenantMapping(row.id);
        const dairyKey = String(row.id || '').toLowerCase();
        const persistedProv = mappingStatusByDairyId.get(dairyKey);
        const adminInfo = adminByDairyId.get(dairyKey);
        const centerInfo = centerByDairyId.get(dairyKey);
        const provisioningStatus = persistedProv || tenantMapping?.provisioningStatus || 'PENDING';
        const isProvisionedActive = provisioningStatus === 'ACTIVE' || provisioningStatus === 'READY';
        const isProvFailed = provisioningStatus === 'FAILED' || provisioningStatus === 'RETRY_REQUIRED';
        const hasCentralActiveCenter = Boolean(centerInfo?.id);
        const isRegistrationEligible = isActive && status === 'ACTIVE' && isProvisionedActive && hasCentralActiveCenter;
        const registrationBlockReason = !isRegistrationEligible
          ? (isProvFailed
              ? 'Dairy database setup failed. Please contact dairy support.'
              : !isProvisionedActive
              ? 'Dairy database is currently initializing. Not ready for new registrations.'
              : !hasCentralActiveCenter
              ? 'Dairy has no active collection center configured yet.'
              : `Dairy status is ${status || 'INACTIVE'}.`)
          : undefined;

        return {
          id: row.id,
          dairyId: row.id,
          name: row.name,
          dairyName: row.name,
          code: row.code,
          registrationNumber: row.code,
          village: row.village_locality || row.city || row.district || null,
          district: row.district || '',
          state: row.state || null,
          contactPhone: row.business_phone || adminInfo?.mobile || null,
          associatedPerson: adminInfo?.fullName || null,
          adminName: adminInfo?.fullName || null,
          associatedPersonPhone: adminInfo?.mobile || row.business_phone || null,
          centerId: centerInfo?.id || null,
          centerCode: centerInfo?.code || null,
          centerName: centerInfo?.name || null,
          latitude: row.latitude !== null ? Number(row.latitude) : null,
          longitude: row.longitude !== null ? Number(row.longitude) : null,
          formattedAddress: row.formatted_address || null,
          distanceKm: distKm,
          distanceMeters: distMeters,
          distanceLabel,
          isActive,
          discoveryStatus: isProvFailed ? 'PROVISIONING_FAILED' : status,
          provisioningStatus,
          isRegistrationEligible,
          registrationBlockReason,
          isOperational: isRegistrationEligible,
        };
      });
    } catch (err: any) {
      logger.error({ error: err.message }, 'GetNearbyDairiesUseCase DB query failed; failing closed with 503');
      throw new DomainError(
        'Nearby dairy directory service is temporarily unavailable due to a database error.',
        'DATABASE_UNAVAILABLE',
        503
      );
    }
  }
}
