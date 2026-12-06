// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// AUTHORITATIVE DAIRY TIMEZONE, BUSINESS DATE & SHIFT RESOLUTION HELPERS
// ==============================================================================
export const DEFAULT_DAIRY_TIMEZONE = 'Asia/Kolkata';
/**
 * Resolves a calendar YYYY-MM-DD business date inside the target dairy timezone
 * (defaults to Asia/Kolkata). Prevents UTC midnight drift between 00:00 and 05:30 IST.
 */
export function formatDateInTimeZone(dateOrIso = new Date(), timeZone = DEFAULT_DAIRY_TIMEZONE) {
    const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
    if (Number.isNaN(d.getTime())) {
        return formatDateInTimeZone(new Date(), timeZone);
    }
    try {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(d);
    }
    catch {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: DEFAULT_DAIRY_TIMEZONE,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(d);
    }
}
/**
 * Extracts 0-23 hour of day in the configured dairy timezone.
 */
export function getHourInTimeZone(dateOrIso = new Date(), timeZone = DEFAULT_DAIRY_TIMEZONE) {
    const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
    if (Number.isNaN(d.getTime()))
        return 8;
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone,
            hour: 'numeric',
            hour12: false,
        }).formatToParts(d);
        const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
        return h === 24 ? 0 : h;
    }
    catch {
        return getHourInTimeZone(d, DEFAULT_DAIRY_TIMEZONE);
    }
}
/**
 * Determines canonical dairy shift ('MORNING' | 'EVENING') in the dairy timezone.
 * Standard Indian dairy windows: Morning [04:00..14:59], Evening [15:00..03:59].
 * Supports configurable dairy shift boundaries (morningStartHour, morningEndHour).
 */
export function resolveShiftInTimeZone(dateOrIso = new Date(), timeZone = DEFAULT_DAIRY_TIMEZONE, boundaries) {
    const hour = getHourInTimeZone(dateOrIso, timeZone);
    const start = boundaries?.morningStartHour !== undefined && Number.isInteger(boundaries.morningStartHour)
        ? boundaries.morningStartHour
        : 4;
    const end = boundaries?.morningEndHour !== undefined && Number.isInteger(boundaries.morningEndHour)
        ? boundaries.morningEndHour
        : 15;
    if (start < end) {
        return hour >= start && hour < end ? 'MORNING' : 'EVENING';
    }
    return hour >= start || hour < end ? 'MORNING' : 'EVENING';
}
/**
 * Formats an ISO timestamp for display inside the dairy timezone.
 */
export function formatDateTimeInTimeZone(dateOrIso, timeZone = DEFAULT_DAIRY_TIMEZONE) {
    const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
    if (Number.isNaN(d.getTime()))
        return String(dateOrIso || '');
    try {
        return new Intl.DateTimeFormat('en-IN', {
            timeZone,
            year: 'numeric',
            month: 'short',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: true,
        }).format(d);
    }
    catch {
        return d.toISOString();
    }
}
//# sourceMappingURL=time.js.map