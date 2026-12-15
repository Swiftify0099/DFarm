import { NormalizedShiftScheduleBoundaries, ShiftScheduleContext } from '@dfarm/shared-types';
/**
 * Computes UTC boundaries [startIso, endIso] covering the full 24h calendar
 * businessDate (YYYY-MM-DD) inside a dairy IANA timezone (e.g. 'Asia/Kolkata').
 * Works deterministically across UTC PostgreSQL, IST PostgreSQL, and pg-mem.
 */
export declare function getTimeZoneDayBounds(businessDate: string, timeZone?: string): {
    startUtcIso: string;
    endUtcIso: string;
};
/**
 * Resolves authoritative Dairy timezone from DB configuration first:
 * Center settings -> Center timezone -> Organization timezone -> Fallback hint -> DEFAULT_DAIRY_TIMEZONE.
 * Prevents clients from spoofing businessDate via arbitrary `x-timezone` headers when DB has an authoritative timezone.
 */
export declare function resolveDairyTimezone(organizationId?: string | null, centerId?: string | null, fallbackTimezone?: string | null): Promise<string>;
export interface AuthoritativeServerTimeContext extends ShiftScheduleContext {
    serverTime: string;
    morningShiftStartHour: number;
    morningShiftEndHour: number;
    eveningShiftStartHour: number;
    eveningShiftEndHour: number;
    formattedTime12h: string;
}
export declare function resolveDairyShiftBoundaries(organizationId?: string | null, centerId?: string | null): Promise<NormalizedShiftScheduleBoundaries>;
export declare function getAuthoritativeServerTimeContext(params: {
    organizationId?: string | null;
    centerId?: string | null;
    requestedTimezone?: string | null;
    now?: Date;
}): Promise<AuthoritativeServerTimeContext>;
//# sourceMappingURL=DairyTimeService.d.ts.map