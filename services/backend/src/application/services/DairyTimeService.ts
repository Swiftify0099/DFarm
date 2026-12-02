import {
  DEFAULT_DAIRY_TIMEZONE,
  formatDateInTimeZone,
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

  // Derive UTC offset for timeZone at midday on cleanDate via Intl formatted parts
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

export async function resolveDairyTimezone(
  organizationId?: string | null,
  centerId?: string | null,
  requestedTimezone?: string | null
): Promise<string> {
  if (requestedTimezone && requestedTimezone.trim()) {
    try {
      new Intl.DateTimeFormat('en-CA', { timeZone: requestedTimezone.trim() }).format(new Date());
      return requestedTimezone.trim();
    } catch {
      // Ignore invalid client header timezone
    }
  }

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
        const cTz = centerRes.rows[0]?.tz;
        if (cTz) return String(cTz);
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
      const oTz = orgRes.rows[0]?.timezone;
      if (oTz) return String(oTz);
    } catch {
      // Unmigrated timezone column fallback
    }
  }

  return DEFAULT_DAIRY_TIMEZONE;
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
}> {
  const now = new Date();
  const timezone = await resolveDairyTimezone(
    params.organizationId,
    params.centerId,
    params.requestedTimezone
  );
  return {
    serverTime: now.toISOString(),
    timezone,
    businessDate: formatDateInTimeZone(now, timezone),
    shift: resolveShiftInTimeZone(now, timezone),
  };
}
