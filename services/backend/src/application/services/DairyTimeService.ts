import {
  DEFAULT_DAIRY_TIMEZONE,
  DEFAULT_EVENING_SHIFT_END_HOUR,
  DEFAULT_EVENING_SHIFT_START_HOUR,
  DEFAULT_MORNING_SHIFT_END_HOUR,
  DEFAULT_MORNING_SHIFT_START_HOUR,
  NormalizedShiftScheduleBoundaries,
  ShiftScheduleContext,
  formatDateInTimeZone,
  formatDateTimeInTimeZone,
  getShiftScheduleContext,
} from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { getServerNow } from '../../shared/time/serverClock.js';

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
    : formatDateInTimeZone(getServerNow(), timeZone);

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

export interface AuthoritativeServerTimeContext extends ShiftScheduleContext {
  serverTime: string;
  morningShiftStartHour: number;
  morningShiftEndHour: number;
  eveningShiftStartHour: number;
  eveningShiftEndHour: number;
  formattedTime12h: string;
}

function isMissingEveningColumnError(err: any): boolean {
  return (
    err?.code === '42703' ||
    /column\s+"?evening_shift_(start|end)_hour"?\s+does not exist/i.test(String(err?.message || ''))
  );
}

function mapShiftBoundaryRow(row: any): NormalizedShiftScheduleBoundaries {
  return {
    morningStartHour: Number(row.morning_shift_start_hour ?? DEFAULT_MORNING_SHIFT_START_HOUR),
    morningEndHour: Number(row.morning_shift_end_hour ?? DEFAULT_MORNING_SHIFT_END_HOUR),
    eveningStartHour: Number(row.evening_shift_start_hour ?? DEFAULT_EVENING_SHIFT_START_HOUR),
    eveningEndHour: Number(row.evening_shift_end_hour ?? DEFAULT_EVENING_SHIFT_END_HOUR),
  };
}

export async function resolveDairyShiftBoundaries(
  organizationId?: string | null,
  centerId?: string | null
): Promise<NormalizedShiftScheduleBoundaries> {
  const orgId = organizationId?.trim();
  if (orgId && !tenantDbManager.isPlatformFederationDairy(orgId)) {
    try {
      const tenantDb = await tenantDbManager.getStrictTenantDb(orgId);
      if (centerId) {
        let centerMc;
        try {
          centerMc = await tenantDb.query(
            `SELECT morning_shift_start_hour, morning_shift_end_hour, evening_shift_start_hour, evening_shift_end_hour
             FROM dairy_measurement_configs
             WHERE organization_id = $1 AND center_id = $2 AND is_active = TRUE
             ORDER BY version_number DESC
             LIMIT 1;`,
            [orgId, centerId]
          );
        } catch (err) {
          if (!isMissingEveningColumnError(err)) throw err;
          centerMc = await tenantDb.query(
            `SELECT morning_shift_start_hour, morning_shift_end_hour
             FROM dairy_measurement_configs
             WHERE organization_id = $1 AND center_id = $2 AND is_active = TRUE
             ORDER BY version_number DESC
             LIMIT 1;`,
            [orgId, centerId]
          );
        }
        if (centerMc.rows.length > 0 && centerMc.rows[0].morning_shift_start_hour != null) {
          return mapShiftBoundaryRow(centerMc.rows[0]);
        }
      }
      let orgMc;
      try {
        orgMc = await tenantDb.query(
          `SELECT morning_shift_start_hour, morning_shift_end_hour, evening_shift_start_hour, evening_shift_end_hour
           FROM dairy_measurement_configs
           WHERE organization_id = $1 AND center_id IS NULL AND is_active = TRUE
           ORDER BY version_number DESC
           LIMIT 1;`,
          [orgId]
        );
      } catch (err) {
        if (!isMissingEveningColumnError(err)) throw err;
        orgMc = await tenantDb.query(
          `SELECT morning_shift_start_hour, morning_shift_end_hour
           FROM dairy_measurement_configs
           WHERE organization_id = $1 AND center_id IS NULL AND is_active = TRUE
           ORDER BY version_number DESC
           LIMIT 1;`,
          [orgId]
        );
      }
      if (orgMc.rows.length > 0 && orgMc.rows[0].morning_shift_start_hour != null) {
        return mapShiftBoundaryRow(orgMc.rows[0]);
      }
    } catch {
      // Fall through to control plane
    }

    try {
      const controlDb = tenantDbManager.getControlPlaneDb();
      let orgRes;
      try {
        orgRes = await controlDb.query(
          `SELECT morning_shift_start_hour, morning_shift_end_hour, evening_shift_start_hour, evening_shift_end_hour
           FROM organizations WHERE id = $1 LIMIT 1;`,
          [orgId]
        );
      } catch (err) {
        if (!isMissingEveningColumnError(err)) throw err;
        orgRes = await controlDb.query(
          `SELECT morning_shift_start_hour, morning_shift_end_hour
           FROM organizations WHERE id = $1 LIMIT 1;`,
          [orgId]
        );
      }
      if (orgRes.rows.length > 0 && orgRes.rows[0].morning_shift_start_hour != null) {
        return mapShiftBoundaryRow(orgRes.rows[0]);
      }
    } catch {
      // Fall back to default boundaries
    }
  }
  return {
    morningStartHour: DEFAULT_MORNING_SHIFT_START_HOUR,
    morningEndHour: DEFAULT_MORNING_SHIFT_END_HOUR,
    eveningStartHour: DEFAULT_EVENING_SHIFT_START_HOUR,
    eveningEndHour: DEFAULT_EVENING_SHIFT_END_HOUR,
  };
}

export async function getAuthoritativeServerTimeContext(params: {
  organizationId?: string | null;
  centerId?: string | null;
  requestedTimezone?: string | null;
  now?: Date;
}): Promise<AuthoritativeServerTimeContext> {
  const now = getServerNow(params.now);
  const [timezone, shiftBounds] = await Promise.all([
    resolveDairyTimezone(params.organizationId, params.centerId, params.requestedTimezone),
    resolveDairyShiftBoundaries(params.organizationId, params.centerId),
  ]);
  const schedule = getShiftScheduleContext(now, timezone, shiftBounds);
  return {
    ...schedule,
    serverTime: now.toISOString(),
    morningShiftStartHour: schedule.morningStartHour,
    morningShiftEndHour: schedule.morningEndHour,
    eveningShiftStartHour: schedule.eveningStartHour,
    eveningShiftEndHour: schedule.eveningEndHour,
    formattedTime12h: formatDateTimeInTimeZone(now, schedule.timezone),
  };
}
