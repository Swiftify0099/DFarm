import {
  DEFAULT_DAIRY_TIMEZONE,
  formatDateInTimeZone,
  formatDateTimeInTimeZone,
  resolveShiftInTimeZone,
} from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';

/**
 * Computes UTC boundaries [startIso, endIso] covering the full 24h calendar
 * businessDate (YYYY-MM-DD) inside a dairy IANA timezone (e.g. 'Asia/Kolkata').
 * Works deterministically across UTC PostgreSQL, IST PostgreSQL, and pg-mem.
 */
export function getTimeZoneDayBounds(
  businessDate: string,
  timeZone: string = DEFAULT_DAIRY_TIMEZONE
): { startUtcIso: string; endUtcIso: string } {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(businessDate || '').trim())
    ? String(businessDate).trim()
    : formatDateInTimeZone(new Date(), timeZone);

  const partsDate = cleanDate.split('-').map((n) => Number(n));
  const y = partsDate[0] || 2026;
  const m = partsDate[1] || 1;
  const d = partsDate[2] || 1;
  const probeUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));

  let offsetMinutes = 330; // Default +05:30 IST
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = dtf.formatToParts(probeUtc);
    const val = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const tzYear = val('year');
    const tzMonth = val('month');
    const tzDay = val('day');
    const tzHour = val('hour') === 24 ? 0 : val('hour');
    const tzMinute = val('minute');
    const tzSecond = val('second');

    const localAsUtcMs = Date.UTC(tzYear, tzMonth - 1, tzDay, tzHour, tzMinute, tzSecond);
    offsetMinutes = Math.round((localAsUtcMs - probeUtc.getTime()) / 60000);
  } catch {
    offsetMinutes = 330;
  }

  const startMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) - offsetMinutes * 60000;
  const endMs = Date.UTC(y, m - 1, d, 23, 59, 59, 999) - offsetMinutes * 60000;

  return {
    startUtcIso: new Date(startMs).toISOString(),
    endUtcIso: new Date(endMs).toISOString(),
  };
}

function isValidIanaTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves authoritative Dairy timezone from DB configuration first:
 * Center settings -> Center timezone -> Organization timezone -> Fallback hint -> DEFAULT_DAIRY_TIMEZONE.
 * Prevents clients from spoofing businessDate via arbitrary `x-timezone` headers when DB has an authoritative timezone.
 */
export async function resolveDairyTimezone(
  organizationId?: string | null,
  centerId?: string | null,
  fallbackTimezone?: string | null
): Promise<string> {
  const orgId = organizationId?.trim();
  if (orgId && !tenantDbManager.isPlatformFederationDairy(orgId)) {
    try {
      if (centerId) {
        const tenantDb = await tenantDbManager.getStrictTenantDb(orgId);
        const centerRes = await tenantDb.query(
          `SELECT COALESCE(cs.business_timezone, dc.timezone) AS tz
           FROM dairy_centers dc
           LEFT JOIN center_settings cs ON cs.center_id = dc.id
           WHERE dc.id = $1 AND dc.organization_id = $2
           LIMIT 1;`,
          [centerId, orgId]
        );
        const cTz = centerRes.rows[0]?.tz ? String(centerRes.rows[0].tz).trim() : '';
        if (cTz && isValidIanaTimeZone(cTz)) return cTz;
      }
    } catch {
      // Fall back to control plane org timezone
    }

    try {
      const controlDb = tenantDbManager.getControlPlaneDb();
      const orgRes = await controlDb.query(
        `SELECT timezone FROM organizations WHERE id = $1 LIMIT 1;`,
        [orgId]
      );
      const oTz = orgRes.rows[0]?.timezone ? String(orgRes.rows[0].timezone).trim() : '';
      if (oTz && isValidIanaTimeZone(oTz)) return oTz;
    } catch {
      // Unmigrated timezone column fallback
    }
  }

  if (fallbackTimezone && fallbackTimezone.trim() && isValidIanaTimeZone(fallbackTimezone.trim())) {
    return fallbackTimezone.trim();
  }

  return DEFAULT_DAIRY_TIMEZONE;
}

export async function resolveDairyShiftBoundaries(
  organizationId?: string | null,
  centerId?: string | null
): Promise<{ morningStartHour: number; morningEndHour: number }> {
  const orgId = organizationId?.trim();
  if (orgId && !tenantDbManager.isPlatformFederationDairy(orgId)) {
    try {
      const tenantDb = await tenantDbManager.getStrictTenantDb(orgId);
      if (centerId) {
        const centerMc = await tenantDb.query(
          `SELECT morning_shift_start_hour, morning_shift_end_hour
           FROM dairy_measurement_configs
           WHERE organization_id = $1 AND center_id = $2 AND is_active = TRUE
           ORDER BY version_number DESC
           LIMIT 1;`,
          [orgId, centerId]
        );
        if (centerMc.rows.length > 0 && centerMc.rows[0].morning_shift_start_hour != null) {
          return {
            morningStartHour: Number(centerMc.rows[0].morning_shift_start_hour),
            morningEndHour: Number(centerMc.rows[0].morning_shift_end_hour ?? 15),
          };
        }
      }
      const orgMc = await tenantDb.query(
        `SELECT morning_shift_start_hour, morning_shift_end_hour
         FROM dairy_measurement_configs
         WHERE organization_id = $1 AND center_id IS NULL AND is_active = TRUE
         ORDER BY version_number DESC
         LIMIT 1;`,
        [orgId]
      );
      if (orgMc.rows.length > 0 && orgMc.rows[0].morning_shift_start_hour != null) {
        return {
          morningStartHour: Number(orgMc.rows[0].morning_shift_start_hour),
          morningEndHour: Number(orgMc.rows[0].morning_shift_end_hour ?? 15),
        };
      }
    } catch {
      // Fall through to control plane
    }

    try {
      const controlDb = tenantDbManager.getControlPlaneDb();
      const orgRes = await controlDb.query(
        `SELECT morning_shift_start_hour, morning_shift_end_hour
         FROM organizations WHERE id = $1 LIMIT 1;`,
        [orgId]
      );
      if (orgRes.rows.length > 0 && orgRes.rows[0].morning_shift_start_hour != null) {
        return {
          morningStartHour: Number(orgRes.rows[0].morning_shift_start_hour),
          morningEndHour: Number(orgRes.rows[0].morning_shift_end_hour ?? 15),
        };
      }
    } catch {
      // Fall back to default boundaries
    }
  }
  return { morningStartHour: 4, morningEndHour: 15 };
}

export async function getAuthoritativeServerTimeContext(params: {
  organizationId?: string | null;
  centerId?: string | null;
  requestedTimezone?: string | null;
}): Promise<{
  serverTime: string;
  timezone: string;
  businessDate: string;
  shift: 'MORNING' | 'EVENING';
  morningShiftStartHour: number;
  morningShiftEndHour: number;
  formattedTime12h: string;
}> {
  const now = new Date();
  const [timezone, shiftBounds] = await Promise.all([
    resolveDairyTimezone(params.organizationId, params.centerId, params.requestedTimezone),
    resolveDairyShiftBoundaries(params.organizationId, params.centerId),
  ]);
  return {
    serverTime: now.toISOString(),
    timezone,
    businessDate: formatDateInTimeZone(now, timezone),
    shift: resolveShiftInTimeZone(now, timezone, shiftBounds),
    morningShiftStartHour: shiftBounds.morningStartHour,
    morningShiftEndHour: shiftBounds.morningEndHour,
    formattedTime12h: formatDateTimeInTimeZone(now, timezone),
  };
}
