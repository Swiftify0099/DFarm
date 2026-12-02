/**
 * Computes UTC boundaries [startIso, endIso] covering the full 24h calendar
 * businessDate (YYYY-MM-DD) inside a dairy IANA timezone (e.g. 'Asia/Kolkata').
 * Works deterministically across UTC PostgreSQL, IST PostgreSQL, and pg-mem.
 */
export declare function getTimeZoneDayBounds(businessDate: string, timeZone?: string): {
    startUtcIso: string;
    endUtcIso: string;
};
export declare function resolveDairyTimezone(organizationId?: string | null, centerId?: string | null, requestedTimezone?: string | null): Promise<string>;
export declare function getAuthoritativeServerTimeContext(params: {
    organizationId?: string | null;
    centerId?: string | null;
    requestedTimezone?: string | null;
}): Promise<{
    serverTime: string;
    timezone: string;
    businessDate: string;
    shift: 'MORNING' | 'EVENING';
}>;
//# sourceMappingURL=DairyTimeService.d.ts.map